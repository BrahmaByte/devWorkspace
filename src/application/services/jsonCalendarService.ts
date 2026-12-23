import { createHash, randomUUID } from "node:crypto";
import {
  calendarDate,
  calendarId,
  type CalendarEntry,
  type JsonCalendarSource,
} from "../../domain/calendar";

interface Store {
  get<T>(key: string, fallback: T): T;
  update(key: string, value: unknown): Thenable<void>;
}
interface SavedSource extends Omit<JsonCalendarSource, "error"> {
  readonly uri: string;
}
const key = "calendar.jsonSources";
export const maxJsonCalendarBytes = 20_000_000;
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const clipped = (value: unknown, max: number): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
const participant = (value: unknown): string => {
  if (typeof value === "string") return clipped(value, 100);
  const person = object(value);
  const email = object(person.emailAddress);
  return clipped(
    email.name ||
      email.address ||
      person.name ||
      person.address ||
      person.email,
    100,
  );
};
const participants = (value: unknown): unknown[] =>
  Array.isArray(value)
    ? value.slice(0, 50)
    : typeof value === "string"
      ? value.slice(0, 5000).split(/[;,]/u)
      : [];
const httpsUrl = (value: unknown): URL | undefined => {
  if (typeof value !== "string" || value.length > 2000) return;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url
      : undefined;
  } catch {
    return;
  }
};
const embeddedUrls = (value: unknown): string[] => {
  const content =
    typeof value === "string" ? value : clipped(object(value).content, 100_000);
  return (content.slice(0, 100_000).match(/https:\/\/[^\s"'<>]+/giu) ?? [])
    .slice(0, 100)
    .map((url) => url.replaceAll("&amp;", "&"));
};
const meetingUrl = (item: Record<string, unknown>): URL | undefined => {
  const candidates = [
    object(item.onlineMeeting).joinUrl,
    item.onlineMeetingUrl,
    item.joinUrl,
    ...embeddedUrls(item.body),
    ...embeddedUrls(item.bodyWithTimeZone),
  ];
  return candidates.map(httpsUrl).find((url) => {
    if (!url) return false;
    const host = url.hostname.toLowerCase();
    return [
      "teams.microsoft.com",
      "teams.live.com",
      "teams.microsoft.us",
      "zoom.us",
      "zoom.com",
      "zoomgov.com",
    ].some((domain) => host === domain || host.endsWith(`.${domain}`));
  });
};
const dateTime = (value: unknown): Date | undefined => {
  const text = clipped(value, 80);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,7})?)?(?:Z|[+-]\d\d:\d\d)$/u.test(
      text,
    )
  )
    return;
  const date = new Date(text);
  return Number.isFinite(date.getTime()) ? date : undefined;
};
const eventDate = (value: unknown, zoned: unknown): Date | undefined => {
  if (zoned !== undefined) return dateTime(zoned);
  const event = object(value);
  const raw = clipped(event.dateTime, 80);
  if (event.timeZone === "UTC") return dateTime(raw + "Z");
  return dateTime(raw);
};
const localDate = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const localTime = (date: Date): string =>
  `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

export function parseJsonCalendar(
  data: unknown,
  source: JsonCalendarSource,
): CalendarEntry[] {
  const rows = Array.isArray(data) ? data : object(data).value;
  const items = source.holidays
    ? Array.isArray(data)
      ? data
      : object(data).holidays
    : rows;
  if (!Array.isArray(items) || items.length > 5000)
    throw new Error("JSON calendar needs an array of up to 5,000 entries.");
  return items.map((raw, index) => {
    const item = object(raw);
    const title = clipped(source.holidays ? item.title : item.subject, 200);
    if (!title) throw new Error(`Entry ${index + 1} needs a title.`);
    let startDate: string;
    let endDate: string;
    let startTime = "";
    let endTime = "";
    let meetingTiming: CalendarEntry["meetingTiming"];
    if (source.holidays) {
      startDate = clipped(item.date, 10);
      endDate = startDate;
      if (!calendarDate(startDate))
        throw new Error(`Holiday ${index + 1} needs a valid YYYY-MM-DD date.`);
      const year = object(data).year;
      if (year !== undefined && year !== Number(startDate.slice(0, 4)))
        throw new Error(`Holiday ${index + 1} does not match the file year.`);
    } else {
      if (item.isAllDay === true) {
        startDate = clipped(
          object(item.start).dateTime || item.startWithTimeZone,
          10,
        );
        const exclusiveEnd = clipped(
          object(item.end).dateTime || item.endWithTimeZone,
          10,
        );
        if (
          !calendarDate(startDate) ||
          !calendarDate(exclusiveEnd) ||
          exclusiveEnd <= startDate
        )
          throw new Error(
            `All-day event ${index + 1} needs a valid date range.`,
          );
        endDate = new Date(Date.parse(exclusiveEnd) - 86_400_000)
          .toISOString()
          .slice(0, 10);
      } else {
        const start = eventDate(item.start, item.startWithTimeZone);
        const end = eventDate(item.end, item.endWithTimeZone);
        if (!start || !end || end <= start)
          throw new Error(
            `Event ${index + 1} needs valid zoned start and end times.`,
          );
        const calendarUid = clipped(item.iCalUId, 2000);
        meetingTiming = {
          start: start.getTime(),
          end: end.getTime(),
          ...(calendarUid && {
            occurrenceKey: createHash("sha256")
              .update(JSON.stringify([calendarUid, start.getTime()]))
              .digest("hex"),
          }),
        };
        startDate = localDate(start);
        endDate = localDate(end);
        startTime = localTime(start);
        endTime = localTime(end);
        if (
          endTime === "00:00" &&
          end.getSeconds() === 0 &&
          end.getMilliseconds() === 0 &&
          endDate > startDate
        ) {
          endDate = new Date(Date.parse(endDate) - 86_400_000)
            .toISOString()
            .slice(0, 10);
          endTime = "24:00";
        }
      }
      if (!calendarDate(startDate) || !calendarDate(endDate))
        throw new Error(
          `Event ${index + 1} is outside the supported calendar years.`,
        );
    }
    const attendees = [
      ...participants(item.attendees),
      ...participants(item.requiredAttendees),
      ...participants(item.optionalAttendees),
    ]
      .map(participant)
      .filter(
        (attendee, index, all) =>
          !!attendee &&
          index ===
            all.findIndex(
              (candidate) => candidate.toLowerCase() === attendee.toLowerCase(),
            ),
      )
      .slice(0, 50);
    const location = object(item.location);
    return {
      id: `${source.id}:${createHash("sha256")
        .update(
          JSON.stringify([
            clipped(item.id || item.iCalUId, 2000),
            source.holidays ? "" : title,
            startDate,
            endDate,
            startTime,
            endTime,
            ...(meetingTiming ? [meetingTiming.start, meetingTiming.end] : []),
            source.holidays ? "" : meetingUrl(item)?.href,
            source.holidays ? "" : httpsUrl(item.webLink)?.href,
          ]),
        )
        .digest("hex")}`,
      kind: source.holidays ? "holiday" : "event",
      sourceId: source.id,
      sourceName: source.name,
      organizer: participant(item.organizer),
      attendees,
      platform:
        clipped(location.displayName, 100) ||
        clipped(item.location, 100) ||
        clipped(item.onlineMeetingProvider, 100),
      title,
      startDate,
      endDate,
      startTime,
      endTime,
      ...(meetingTiming && { meetingTiming }),
      agenda: clipped(
        source.holidays ? item.description : item.bodyPreview,
        5000,
      ),
      color: source.color,
      leaveTypeId: "",
      quantity: 0,
    };
  });
}

export class JsonCalendarService {
  private readonly cache = new Map<string, CalendarEntry[]>();
  private readonly links = new Map<string, string>();
  private readonly meetingLinks = new Map<string, string>();
  private readonly errors = new Map<string, string>();
  private loadingSaved: Promise<void> | undefined;
  private operations: Promise<void> = Promise.resolve();

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operations.then(operation);
    this.operations = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  public constructor(
    private readonly store: Store,
    private readonly read: (uri: string) => Promise<Uint8Array>,
    private readonly localOverlaps: (
      startDate: string,
      endDate: string,
    ) => readonly CalendarEntry[] = () => [],
    private readonly exclusions?: {
      list(): Promise<Set<string>>;
      add(id: string): Promise<void>;
      removeSource(sourceId: string): Promise<void>;
    },
  ) {}
  private saved(): SavedSource[] {
    const value: unknown = this.store.get(key, []);
    return Array.isArray(value)
      ? (value as unknown[]).filter((item): item is SavedSource => {
          const source = object(item);
          return (
            calendarId(source.id) &&
            typeof source.name === "string" &&
            !!source.name.trim() &&
            source.name.length <= 100 &&
            typeof source.color === "string" &&
            /^#[a-f0-9]{6}$/iu.test(source.color) &&
            source.format === "json" &&
            typeof source.holidays === "boolean" &&
            typeof source.uri === "string" &&
            source.uri.startsWith("file:") &&
            source.uri.length <= 4000
          );
        })
      : [];
  }
  public sources(): JsonCalendarSource[] {
    return this.saved().map((source) => ({
      id: source.id,
      name: source.name,
      color: source.color,
      holidays: source.holidays,
      format: "json",
      error: this.errors.get(source.id),
    }));
  }
  public entries(year: number): CalendarEntry[] {
    return [...this.cache.values()]
      .flat()
      .filter(
        (entry) =>
          entry.startDate <= `${year}-12-31` &&
          entry.endDate >= `${year}-01-01`,
      );
  }
  public event(id: string): CalendarEntry | undefined {
    return [...this.cache.values()].flat().find((entry) => entry.id === id);
  }
  public link(id: string): string | undefined {
    return this.event(id) ? this.links.get(id) : undefined;
  }
  public meetingLink(id: string): string | undefined {
    return this.event(id) ? this.meetingLinks.get(id) : undefined;
  }
  private async load(source: SavedSource): Promise<void> {
    const bytes = await this.read(source.uri);
    if (bytes.byteLength > maxJsonCalendarBytes)
      throw new Error("JSON calendar must be at most 20 MB.");
    let data: unknown;
    try {
      data = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      ) as unknown;
    } catch {
      throw new Error("Choose a valid UTF-8 JSON calendar file.");
    }
    const removed = source.holidays ? await this.exclusions?.list() : undefined;
    // Apply exclusions before checking overlaps so leave can replace a removed holiday.
    const entries = parseJsonCalendar(data, source).filter(
      (entry) =>
        !source.holidays ||
        !(
          removed?.has(entry.id) ??
          this.store.get("calendar.removed." + entry.id, false)
        ),
    );
    if (source.holidays) {
      const otherHolidays = [...this.cache.entries()]
        .filter(([id]) => id !== source.id)
        .flatMap(([, loaded]) =>
          loaded.filter((entry) => entry.kind === "holiday"),
        );
      const accepted: CalendarEntry[] = [];
      for (const entry of entries) {
        if (
          [
            ...this.localOverlaps(entry.startDate, entry.endDate),
            ...otherHolidays,
            ...accepted,
          ].some(
            (other) =>
              (other.kind === "leave" || other.kind === "holiday") &&
              other.startDate <= entry.endDate &&
              other.endDate >= entry.startDate,
          )
        )
          throw new Error(
            `Holiday ${entry.startDate} overlaps saved leave or another holiday.`,
          );
        accepted.push(entry);
      }
    }
    const rows = Array.isArray(data) ? data : object(data).value;
    for (const entry of this.cache.get(source.id) ?? []) {
      this.links.delete(entry.id);
      this.meetingLinks.delete(entry.id);
    }
    if (!source.holidays && Array.isArray(rows))
      rows.forEach((raw, index) => {
        const item = object(raw);
        const id = entries[index]!.id;
        const meeting = meetingUrl(item);
        const link = meeting ?? httpsUrl(item.webLink);
        if (meeting) this.meetingLinks.set(id, meeting.toString());
        if (link) this.links.set(id, link.toString());
      });
    this.cache.set(source.id, [
      ...new Map(entries.map((entry) => [entry.id, entry])).values(),
    ]);
    this.errors.delete(source.id);
  }
  public syncExclusions(): Promise<boolean> {
    return this.enqueue(async () => {
      if (!this.exclusions || !this.saved().some((source) => source.holidays))
        return false;
      const removed = await this.exclusions.list();
      let changed = false;
      for (const [sourceId, entries] of this.cache) {
        if (entries[0]?.kind !== "holiday") continue;
        const visible = entries.filter((entry) => !removed.has(entry.id));
        if (visible.length === entries.length) continue;
        this.cache.set(sourceId, visible);
        changed = true;
      }
      return changed;
    });
  }
  private async loadAllSaved(): Promise<void> {
    const sources = this.saved();
    for (const id of this.cache.keys()) {
      if (!sources.some((source) => source.id === id)) this.clear(id);
    }
    for (const source of sources) {
      try {
        await this.load(source);
      } catch {
        this.errors.set(
          source.id,
          "File unavailable or invalid. Refresh this source.",
        );
      }
    }
  }
  public loadSaved(): Promise<void> {
    this.loadingSaved ??= this.enqueue(() => this.loadAllSaved()).finally(
      () => {
        this.loadingSaved = undefined;
      },
    );
    return this.loadingSaved;
  }
  public async add(
    uri: string,
    name: string,
    color: `#${string}`,
    holidays: boolean,
  ): Promise<void> {
    await this.enqueue(async () => {
      const sources = this.saved();
      if (sources.length >= 5)
        throw new Error(
          "Remove a JSON calendar before adding another (five-source limit).",
        );
      if (sources.some((source) => source.uri === uri))
        throw new Error("This JSON file is already connected.");
      if (
        !uri.startsWith("file:") ||
        uri.length > 4000 ||
        !name.trim() ||
        name.length > 100 ||
        !/^#[a-f0-9]{6}$/iu.test(color)
      )
        throw new Error("Invalid JSON calendar settings.");
      const source: SavedSource = {
        id: randomUUID(),
        name: name.trim(),
        color,
        holidays,
        format: "json",
        uri,
      };
      await this.load(source);
      try {
        await this.store.update(key, [...sources, source]);
      } catch (error) {
        this.clear(source.id);
        throw error;
      }
    });
  }
  public async refresh(id: string): Promise<void> {
    await this.enqueue(async () => {
      const source = this.saved().find((item) => item.id === id);
      if (!source) throw new Error("JSON calendar not found.");
      try {
        await this.load(source);
      } catch (error) {
        this.errors.set(
          id,
          "File unavailable or invalid. Refresh this source.",
        );
        throw error;
      }
    });
  }
  public removeHoliday(id: string): Promise<void> {
    return this.enqueue(async () => {
      const entry = this.event(id);
      const sources = this.saved();
      const source = sources.find((item) => item.id === entry?.sourceId);
      if (!source?.holidays || entry?.kind !== "holiday")
        throw new Error("Holiday no longer available. Refresh the calendar.");
      if (this.exclusions) await this.exclusions.add(id);
      else await this.store.update("calendar.removed." + id, true);
      this.cache.set(
        source.id,
        (this.cache.get(source.id) ?? []).filter((item) => item.id !== id),
      );
    });
  }
  public async remove(id: string): Promise<void> {
    await this.enqueue(async () => {
      const sources = this.saved();
      if (!sources.some((source) => source.id === id))
        throw new Error("JSON calendar not found.");
      await this.store.update(
        key,
        sources.filter((source) => source.id !== id),
      );
      this.clear(id);
      if (sources.some((source) => source.id === id && source.holidays))
        await this.exclusions?.removeSource(id);
    });
  }

  private clear(id: string): void {
    for (const entry of this.cache.get(id) ?? []) {
      this.links.delete(entry.id);
      this.meetingLinks.delete(entry.id);
    }
    this.cache.delete(id);
    this.errors.delete(id);
  }
}
