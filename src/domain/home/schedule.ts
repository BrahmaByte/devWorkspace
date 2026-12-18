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

function meetingBounds(entry: CalendarEntry) {
  return {
    start:
      entry.meetingTiming?.start ??
      Date.parse(entry.startDate + "T" + entry.startTime),
    end:
      entry.meetingTiming?.end ??
      Date.parse(entry.endDate + "T" + entry.endTime),
  };
}

export function meetingDuration(entry: CalendarEntry): string {
  if (!entry.startTime || !entry.endTime) return "";
  const { start, end } = meetingBounds(entry);
  if (!(end > start)) return "";
  const minutes = Math.max(1, Math.round((end - start) / 60000));
  if (minutes <= 60) return minutes + " min";
  const remainder = minutes % 60;
  return (
    Math.floor(minutes / 60) +
    "hr" +
    (remainder ? " " + remainder + " min" : "")
  );
}

export function homeMeetings(entries: readonly CalendarEntry[], now: Date) {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const timestamp = now.getTime();
  let refreshAt = new Date(now).setHours(24, 0, 0, 0);
  const active = [];
  const upcoming = [];
  for (const entry of entries) {
    if (
      entry.kind !== "event" ||
      entry.startDate !== today ||
      !entry.startTime ||
      !entry.endTime
    )
      continue;
    const { start, end } = meetingBounds(entry);
    if (!(end > start && end > timestamp)) continue;
    const inProgress = start <= timestamp;
    refreshAt = Math.min(refreshAt, inProgress ? end : start);
    const endDay = entry.endDate === today ? "" : " (" + entry.endDate + ")";
    const item = {
      ...entry,
      inProgress,
      start,
      timeLabel:
        entry.startTime +
        " – " +
        entry.endTime +
        endDay +
        " · " +
        meetingDuration(entry),
    };
    if (inProgress) active.push(item);
    else upcoming.push(item);
  }
  upcoming.sort((a, b) => a.start - b.start);
  const nextStart = upcoming[0]?.start;
  active.sort((a, b) => b.start - a.start);
  return {
    today,
    refreshAt,
    meetings: [
      ...upcoming.filter((item) => item.start === nextStart),
      ...active,
    ],
  };
}
