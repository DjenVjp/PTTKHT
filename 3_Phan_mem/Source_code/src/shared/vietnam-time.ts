const vietnamPartsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function getVietnamParts(value: Date | string) {
  const date = typeof value === "string" ? new Date(value) : value;
  const parts = Object.fromEntries(
    vietnamPartsFormatter.formatToParts(date).map(({ type, value: partValue }) => [type, partValue]),
  );
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return {
    day: parts.day,
    month: parts.month,
    year: parts.year,
    hour,
    minute: parts.minute,
    second: parts.second,
  };
}

export function formatVietnamDateTime(value: Date | string): string {
  const { hour, minute, day, month, year } = getVietnamParts(value);
  return `${hour}:${minute} ${day}/${month}/${year}`;
}

export function formatVietnamDateTimeSeconds(value: Date | string): string {
  const { hour, minute, second, day, month, year } = getVietnamParts(value);
  return `${hour}:${minute}:${second} ${day}/${month}/${year}`;
}
