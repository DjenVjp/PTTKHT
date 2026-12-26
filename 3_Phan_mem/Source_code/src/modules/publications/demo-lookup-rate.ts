const windowMs = 60_000;
const perUserLimit = 20;
const processLimit = 120;
let endsAt = 0;
let total = 0;
const counts = new Map<string, number>();

export function reserveDemoLookup(userId: string, now = Date.now()) {
  if (now >= endsAt) {
    endsAt = now + windowMs;
    total = 0;
    counts.clear();
  }
  const count = counts.get(userId) ?? 0;
  if (total >= processLimit || count >= perUserLimit) return Math.ceil((endsAt - now) / 1_000);
  total++;
  counts.set(userId, count + 1);
  return 0;
}
