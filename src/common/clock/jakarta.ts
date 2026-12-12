// Asia/Jakarta tidak memakai DST (UTC+7 tetap).
const OFFSET_SEC = 7 * 3600;

export const jakartaDate = (sec: number) => new Date((sec + OFFSET_SEC) * 1000).toISOString().slice(0, 10);

export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(s: string, n: number): string {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const iso = (sec: number) => new Date(sec * 1000).toISOString();
export const isoOrNull = (sec: number | null | undefined) => (sec == null ? null : iso(sec));
/** Menit sejak tengah malam Jakarta. */
export const jakartaMinutes = (sec: number) => Math.floor((((sec + OFFSET_SEC) % 86400) + 86400) % 86400 / 60);
