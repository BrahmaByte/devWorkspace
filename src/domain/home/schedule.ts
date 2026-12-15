import type { CalendarEntry } from "../calendar";

export function findMeetingConflicts(
  entries: readonly CalendarEntry[],
  day: string,
): ReadonlySet<string> {
  const intervals = entries
    .filter(
      (entry) =>
        entry.kind === "event" &&
        entry.startTime &&
        entry.endTime &&
        entry.startDate <= day &&
        entry.endDate >= day,
    )
    .map((entry) => ({
      id: entry.id,
      start: entry.startDate < day ? "00:00" : entry.startTime,
      end: entry.endDate > day ? "24:00" : entry.endTime,
    }))
    .filter(({ start, end }) => start < end)
    .sort((a, b) => a.start.localeCompare(b.start));

  const conflicts = new Set<string>();
  let latestEnding: (typeof intervals)[number] | undefined;
  for (const interval of intervals) {
    if (latestEnding && interval.start < latestEnding.end) {
      conflicts.add(latestEnding.id);
      conflicts.add(interval.id);
    }
    if (!latestEnding || interval.end > latestEnding.end) {
      latestEnding = interval;
    }
  }
  return conflicts;
}
