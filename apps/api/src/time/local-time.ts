/**
 * Converts a wall-clock time in a trip's time zone to an instant.
 *
 * Instants are whole minutes since the Unix epoch, the unit the solver uses.
 * The current time is always passed in; nothing here reads the clock.
 */

export type LocalTimeResult =
  | { ok: true; at: number; date: string }
  | { ok: false; reason: "nonexistent" };

const MINUTES_PER_DAY = 24 * 60;
const MS_PER_MINUTE = 60_000;

/** The zone's wall clock at an instant, encoded as if it were UTC, in minutes. */
function wallClockAt(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at * MS_PER_MINUTE);
  const get = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value);
  return (
    Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute")) / MS_PER_MINUTE
  );
}

const isoDate = (wallClock: number): string =>
  new Date(wallClock * MS_PER_MINUTE).toISOString().slice(0, 10);

/** Every instant with this wall clock: none if skipped, two if repeated. Earliest first. */
function instantsFor(wallClock: number, timeZone: string): number[] {
  // The offsets a day either side cover any clock change in between.
  const offsets = [wallClock - MINUTES_PER_DAY, wallClock + MINUTES_PER_DAY].map(
    (at) => wallClockAt(at, timeZone) - at,
  );
  return [...new Set(offsets.map((offset) => wallClock - offset))]
    .filter((at) => wallClockAt(at, timeZone) === wallClock)
    .sort((a, b) => a - b);
}

/**
 * `localTime` is "HH:mm" and `date` is "YYYY-MM-DD", both already validated.
 * With no date, this is the next time that clock time comes round.
 */
export function resolveLocalTime(input: {
  localTime: string;
  date: string | null;
  timeZone: string;
  now: number;
}): LocalTimeResult {
  const { localTime, date, timeZone, now } = input;
  const wallClockOn = (day: string): number =>
    Date.parse(`${day}T${localTime}:00Z`) / MS_PER_MINUTE;

  if (date !== null) {
    const at = instantsFor(wallClockOn(date), timeZone)[0];
    return at === undefined ? { ok: false, reason: "nonexistent" } : { ok: true, at, date };
  }

  const today = wallClockOn(isoDate(wallClockAt(now, timeZone)));
  for (const wallClock of [today, today + MINUTES_PER_DAY]) {
    const instants = instantsFor(wallClock, timeZone);
    if (instants.length === 0) return { ok: false, reason: "nonexistent" };
    const at = instants.find((instant) => instant >= now);
    if (at !== undefined) return { ok: true, at, date: isoDate(wallClock) };
  }
  return { ok: false, reason: "nonexistent" };
}
