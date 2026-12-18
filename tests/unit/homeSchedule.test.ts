import assert from "node:assert/strict";
import { it } from "node:test";
import type { CalendarEntry } from "../../src/domain/calendar";
import {
  findMeetingConflicts,
  homeMeetings,
  meetingDuration,
} from "../../src/domain/home/schedule";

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

void it("shows only today's in-progress or upcoming timed meetings", () => {
  const now = Date.parse(day + "T10:00");
  const excluded = [
    meeting("tomorrow", "08:00", "09:00", {
      startDate: "2026-12-16",
      endDate: "2026-12-16",
    }),
    meeting("yesterday", "23:00", "10:30", { startDate: "2026-12-14" }),
    meeting("ended", "09:00", "10:00"),
    meeting("all day", "", ""),
    meeting("plan", "10:00", "12:00", { kind: "plan" }),
  ];
  assert.deepEqual(homeMeetings(excluded, new Date(now)).meetings, []);
  const entries = [
    ...excluded,
    meeting("later", "13:00", "14:00"),
    meeting("active", "09:30", "10:35"),
  ];
  assert.equal(
    homeMeetings(entries, new Date(now)).meetings[1]?.timeLabel,
    "09:30 – 10:35 · 1hr 5 min",
  );
  assert.equal(
    homeMeetings(entries, new Date(day + "T10:35")).meetings[0]?.id,
    "later",
  );
});

void it("formats short, hour-long and multi-hour meeting ranges", () => {
  for (const [end, duration] of [
    ["10:25", "25 min"],
    ["11:00", "60 min"],
    ["12:00", "2hr"],
    ["12:15", "2hr 15 min"],
  ] as const) {
    assert.equal(meetingDuration(meeting("call", "10:00", end)), duration);
    assert.equal(
      homeMeetings([meeting("call", "10:00", end)], new Date(day + "T09:00"))
        .meetings[0]?.timeLabel,
      `10:00 – ${end} · ${duration}`,
    );
  }
});

void it("keeps upcoming and overlapping meetings visible through start and end boundaries", () => {
  const entries = [
    meeting("long", "09:00", "12:00"),
    meeting("later", "13:00", "14:00"),
    meeting("short", "10:00", "10:30"),
    meeting("parallel", "10:00", "11:00"),
  ];
  const before = homeMeetings(entries, new Date(day + "T09:30"));
  assert.deepEqual(
    before.meetings.map((e) => [e.id, e.inProgress]),
    [
      ["short", false],
      ["parallel", false],
      ["long", true],
    ],
  );
  assert.equal(before.refreshAt, Date.parse(day + "T10:00"));
  const during = homeMeetings(entries, new Date(before.refreshAt));
  assert.deepEqual(
    during.meetings.map((e) => [e.id, e.inProgress]),
    [
      ["later", false],
      ["short", true],
      ["parallel", true],
      ["long", true],
    ],
  );
  assert.equal(during.refreshAt, Date.parse(day + "T10:30"));
  assert.deepEqual(
    homeMeetings(entries, new Date(during.refreshAt)).meetings.map((e) => e.id),
    ["later", "parallel", "long"],
  );
});

void it("switches to the next local date at midnight even during an overnight meeting", () => {
  const tomorrow = "2026-12-16";
  const entries = [
    meeting("late", "23:00", "01:00", { endDate: tomorrow }),
    meeting("morning", "08:00", "08:30", {
      startDate: tomorrow,
      endDate: tomorrow,
    }),
  ];
  const previous = homeMeetings(entries, new Date(day + "T23:59"));
  assert.equal(previous.refreshAt, Date.parse(tomorrow + "T00:00"));
  assert.deepEqual(
    previous.meetings.map((e) => e.id),
    ["late"],
  );
  const current = homeMeetings(entries, new Date(previous.refreshAt));
  assert.equal(current.today, tomorrow);
  assert.deepEqual(
    current.meetings.map((e) => e.id),
    ["morning"],
  );
  assert.equal(current.refreshAt, Date.parse(tomorrow + "T08:00"));
});
