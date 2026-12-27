// Shifts are stored as UTC milliseconds plus the time zone the worker was in.
// Everything shown to people is wall-clock time in that zone.
export const MINUTE = 60_000;
export const floorMinute = ms => Math.floor(ms / MINUTE) * MINUTE;

export function validZone(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return typeof tz === 'string' && tz.length > 0; }
  catch { return false; }
}

// -> "2026-12-26T08:30"
export function toLocal(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }).formatToParts(ms).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// Returns null for malformed input and for times skipped when daylight saving starts.
// When a time happens twice (daylight saving ends), the earlier one is used.
export function fromLocal(local, tz) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local ?? '')) return null;
  const naive = Date.parse(local + 'Z');
  if (Number.isNaN(naive)) return null;
  const offset = at => Date.parse(toLocal(at, tz) + 'Z') - at;
  const day = 86_400_000;
  const hits = [offset(naive - day), offset(naive + day)]
    .map(o => naive - o).filter(ms => toLocal(ms, tz) === local);
  return hits.length ? Math.min(...hits) : null;
}
