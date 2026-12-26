import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const hashLength = 64;
const hashPattern = /^scrypt\$32768\$8\$3\$([0-9a-f]{32})\$([0-9a-f]{128})$/;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, hashLength, options, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  return ["scrypt", options.N, options.r, options.p, salt.toString("hex"), hash.toString("hex")].join("$");
}

export async function verifyPassword(password: string, storedHash: string | undefined) {
  const match = hashPattern.exec(storedHash ?? "");
  // Unknown accounts and unsupported hashes incur the same scrypt work.
  const salt = match ? Buffer.from(match[1], "hex") : Buffer.alloc(16);
  const expected = match ? Buffer.from(match[2], "hex") : Buffer.alloc(hashLength);
  const valid = timingSafeEqual(await derive(password, salt), expected);
  return match !== null && valid;
}
