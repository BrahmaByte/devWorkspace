import type { CalendarEntry } from "../calendar";

export function findMeetingConflicts(
  entries: readonly CalendarEntry[],
  day: string,
): ReadonlySet<string> {
  const midnight = new Date(day + "T00:00:00");
  const dayStart = midnight.getTime();
  const dayEnd = midnight.setDate(midnight.getDate() + 1);
  const occurrences = new Map<
    string,
    { ids: string[]; start: number; end: number }
  >();

  for (const entry of entries) {
    if (entry.kind !== "event" || !entry.startTime || !entry.endTime) continue;
    const timing = entry.meetingTiming;
    const start = Math.max(
      dayStart,
      timing?.start ?? Date.parse(entry.startDate + "T" + entry.startTime),
    );
    const end = Math.min(
      dayEnd,
      timing?.end ?? Date.parse(entry.endDate + "T" + entry.endTime),
    );
    if (!(start < end)) continue;

    const key = timing?.occurrenceKey ?? entry.id;
    const occurrence = occurrences.get(key);
    if (occurrence) {
      occurrence.ids.push(entry.id);
      occurrence.end = Math.max(occurrence.end, end);
    } else {
      occurrences.set(key, { ids: [entry.id], start, end });
    }
  }

  const intervals = [...occurrences.values()].sort((a, b) => a.start - b.start);
  const conflicts = new Set<string>();
  let latestEnding: (typeof intervals)[number] | undefined;
  for (const interval of intervals) {
    if (latestEnding && interval.start < latestEnding.end) {
      if (!conflicts.has(latestEnding.ids[0]!)) {
        for (const id of latestEnding.ids) conflicts.add(id);
      }
      for (const id of interval.ids) conflicts.add(id);
    }
    if (!latestEnding || interval.end > latestEnding.end)
      latestEnding = interval;
  }
  return conflicts;
}
