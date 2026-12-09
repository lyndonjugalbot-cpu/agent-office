/** "3:45pm" on the same calendar day as `now`, otherwise "Fri 3:45pm" (in `timeZone`, or the local zone). */
export function formatResetTime(at: Date, now: Date, timeZone?: string): string {
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone })
    .format(at)
    .toLowerCase()
    .replace(/\s/g, ''); // ICU puts U+202F before AM/PM
  const day = (d: Date): string => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).format(d);
  if (day(at) === day(now)) return time;
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(at);
  return `${weekday} ${time}`;
}
