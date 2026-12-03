// Today in the traveller's own time zone, as YYYY-MM-DD: the default
// for "when did this happen" fields (structural -- the usual case is
// recording it the day it happens) and the latest date they accept.
// Only for forms that mount after a click, in the browser, so this is
// the browser's clock, never the server's UTC one.
export function localToday(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
