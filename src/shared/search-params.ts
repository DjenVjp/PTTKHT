export type PageSearchParams = Record<string, string | string[] | undefined>;

export function serializeSearchParams(values: PageSearchParams) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) query.append(key, item);
    }
  }
  return query.toString();
}
