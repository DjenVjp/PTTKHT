const { spawn } = require("node:child_process");
const { openSync, writeFileSync, writeSync } = require("node:fs");
const process = require("node:process");

const [next, cwd, port, output, errors, pidFile] = process.argv.slice(2);
const stderr = openSync(errors, "w");
const server = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", port], {
  cwd,
  detached: true,
  windowsHide: true,
  stdio: ["ignore", openSync(output, "w"), stderr],
});

server.once("error", (error) => {
  writeSync(stderr, error.message + "\n");
  process.exitCode = 1;
});

server.once("spawn", () => {
  try {
    writeFileSync(pidFile, String(server.pid));
    server.unref();
  } catch (error) {
    server.kill();
    writeSync(stderr, error.message + "\n");
    process.exitCode = 1;
  }
});
