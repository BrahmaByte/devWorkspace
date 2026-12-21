import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { HolidayExclusions } from "../../src/infrastructure/calendar/holidayExclusions";
import { JsonCalendarService } from "../../src/application/services/jsonCalendarService";

void it("keeps parallel holiday removals across windows, title changes and restart", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "holidays-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const saved = new Map<string, unknown>();
  const store = {
    get<T>(k: string, d: T) {
      return (saved.get(k) as T) ?? d;
    },
    update(k: string, v: unknown) {
      saved.set(k, v);
      return Promise.resolve();
    },
  };
  const holidays = [
    { date: "2027-01-04", title: "First", id: "A" },
    { date: "2027-01-05", title: "Second" },
    { date: "2027-01-06", title: "Third" },
  ];
  const open = () =>
    new JsonCalendarService(
      store,
      () => Promise.resolve(Buffer.from(JSON.stringify({ holidays }))),
      undefined,
      new HolidayExclusions(dir),
    );
  const a = open(),
    b = open();
  await a.add("file:///h.json", "Annual", "#3378e6", true);
  await b.loadSaved();
  await Promise.all([
    a.removeHoliday(a.entries(2027)[0]!.id),
    b.removeHoliday(b.entries(2027)[1]!.id),
  ]);
  assert.equal(await b.syncExclusions(), true);
  assert.deepEqual(
    b.entries(2027).map((e) => e.title),
    ["Third"],
  );
  assert.equal(await b.syncExclusions(), false);
  holidays[0]!.title = "Renamed";
  holidays[1]!.title = "Also renamed";
  const c = open();
  await c.loadSaved();
  assert.deepEqual(
    c.entries(2027).map((e) => e.title),
    ["Third"],
  );
  const markers = new HolidayExclusions(dir);
  const other = "12345678-1234-4234-8234-123456789abc:" + "a".repeat(64);
  await markers.add(other);
  await c.remove(c.sources()[0]!.id);
  assert.deepEqual(await markers.list(), new Set([other]));
});
