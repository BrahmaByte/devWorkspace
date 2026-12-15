import assert from "node:assert/strict";
import { it } from "node:test";
import type { CalendarEntry } from "../../src/domain/calendar";
import { findMeetingConflicts } from "../../src/domain/home/schedule";

const day = "2026-12-15";
const meeting = (
  id: string,
  startTime: string,
  endTime: string,
  changes: Partial<CalendarEntry> = {},
): CalendarEntry => ({
  id,
  kind: "event",
  title: id,
  startDate: day,
  endDate: day,
  startTime,
  endTime,
  agenda: "",
  color: "blue",
  leaveTypeId: "",
  quantity: 0,
  ...changes,
});

void it("marks both meetings in a conflict without marking back-to-back or all-day entries", () => {
  const entries = [
    meeting("late", "10:30", "11:00", { sourceId: "calendar-b" }),
    meeting("early", "10:00", "10:45", { sourceId: "calendar-a" }),
    meeting("back-to-back", "11:00", "11:30"),
    meeting("nested", "10:10", "10:20"),
    meeting("all-day", "", ""),
    meeting("plan", "10:05", "10:35", { kind: "plan" }),
    meeting("empty", "10:12", "10:12"),
  ];
  assert.deepEqual([...findMeetingConflicts(entries, day)].sort(), [
    "early",
    "late",
    "nested",
  ]);
});

void it("checks overnight meetings only within the selected day", () => {
  const overnight = meeting("overnight", "23:00", "00:30", {
    startDate: "2026-12-14",
  });
  const midnight = meeting("midnight", "00:15", "00:45");
  const endsAtMidnight = meeting("previous night", "23:00", "24:00", {
    startDate: "2026-12-14",
    endDate: "2026-12-14",
  });
  assert.deepEqual(
    [
      ...findMeetingConflicts([overnight, midnight, endsAtMidnight], day),
    ].sort(),
    ["midnight", "overnight"],
  );
});
