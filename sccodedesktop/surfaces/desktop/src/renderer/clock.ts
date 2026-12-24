/** `14:32`; with its day when that is not today, and its year when that is not this one. */
export function clock(at: string | undefined, now = new Date()): string {
  if (at === undefined) return '';
  const then = new Date(at);
  const two = (n: number): string => String(n).padStart(2, '0');
  const time = `${two(then.getHours())}:${two(then.getMinutes())}`;
  if (then.toDateString() === now.toDateString()) return time;
  const day = `${String(then.getMonth() + 1)}-${String(then.getDate())}`;
  return `${then.getFullYear() === now.getFullYear() ? day : `${String(then.getFullYear())}-${day}`} ${time}`;
}
