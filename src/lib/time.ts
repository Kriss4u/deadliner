const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "3d 4h", "5h 12m", "8m". Used as server-side text; the browser keeps it ticking. */
export function formatDuration(ms: number): string {
  const abs = Math.max(0, ms);
  if (abs >= DAY) return `${Math.floor(abs / DAY)}d ${Math.floor((abs % DAY) / HOUR)}h`;
  if (abs >= HOUR) return `${Math.floor(abs / HOUR)}h ${Math.floor((abs % HOUR) / MINUTE)}m`;
  return `${Math.max(1, Math.ceil(abs / MINUTE))}m`;
}

const UTC_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

/** Shown until the browser replaces it with the visitor's local time. */
export function formatUtc(date: Date): string {
  return `${UTC_FORMAT.format(date)} UTC`;
}

/** Value for <input type="datetime-local"> in UTC. */
export function toDatetimeLocalUtc(date: Date): string {
  return date.toISOString().slice(0, 16);
}

/**
 * Turns the form value (the visitor's local time) into a real point in time.
 * `offsetMinutes` is what the browser's Date#getTimezoneOffset() returned.
 */
export function parseLocalDateTime(value: string, offsetMinutes: number): Date {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return new Date(Number.NaN);
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  return new Date(Date.UTC(y, mo - 1, d, h, mi) + offsetMinutes * MINUTE);
}
