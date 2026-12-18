import { randomUUID } from "node:crypto";
import {
  calendarId,
  calendarDayCount,
  calendarLeaveCount,
  calendarYear,
  validCalendarInput,
  validLeaveType,
  type CalendarInput,
  type CalendarEntry,
  type JsonCalendarSource,
  type CalendarState,
  type LeaveType,
} from "../../domain/calendar";
import type { CalendarRepository } from "../../infrastructure/database/calendarRepository";

export class CalendarService {
  private writes = Promise.resolve();

  private enqueue(operation: () => Promise<void>): Promise<void> {
    const result = this.writes.then(operation);
    this.writes = result.catch(() => undefined);
    return result;
  }

  public constructor(
    private readonly repository: CalendarRepository,
    private readonly imported: (
      year: number,
    ) => readonly CalendarEntry[] = () => [],
    private readonly sources: () => readonly JsonCalendarSource[] = () => [],
  ) {}
  public getState(year: number): CalendarState {
    if (!calendarYear(year))
      throw new Error("Choose a year between 1900 and 2100.");
    const state = this.repository.getState(year);
    return {
      ...state,
      entries: [...state.entries, ...this.imported(year)],
      sources: this.sources(),
    };
  }
  public getPlannerState(year: number, now = new Date()): CalendarState {
    const state = this.getState(year);
    const synced = new Set(
      state.sources
        ?.filter((source) => source.holidays && !source.error)
        .map((source) => source.id),
    );
    if (!synced.size) return state;

    // Skip weekends only so a holiday on the next weekday is itself announced.
    const next = new Date(now);
    next.setHours(12, 0, 0, 0);
    do {
      next.setDate(next.getDate() + 1);
    } while (next.getDay() === 0 || next.getDay() === 6);
    const targetYear = next.getFullYear();
    const date = [
      targetYear,
      String(next.getMonth() + 1).padStart(2, "0"),
      String(next.getDate()).padStart(2, "0"),
    ].join("-");
    const entries =
      year === targetYear
        ? state.entries
        : [
            ...this.repository.listOverlapping(date, date),
            ...this.imported(targetYear),
          ];
    const items = new Set<string>();
    for (const entry of entries) {
      if (entry.startDate > date || entry.endDate < date) continue;
      if (
        entry.kind === "holiday" &&
        (!entry.sourceId || synced.has(entry.sourceId))
      )
        items.add("Holiday · " + entry.title);
      if (entry.kind === "leave") items.add("Leave · " + entry.title);
    }
    if (!items.size) return state;
    return { ...state, nextWorkday: { date, items: [...items] } };
  }

  public save(input: CalendarInput | CalendarEntry): Promise<void> {
    return this.enqueue(() => this.saveEntry(input));
  }

  private async saveEntry(input: CalendarInput | CalendarEntry): Promise<void> {
    if (!validCalendarInput(input))
      throw new Error(
        "Check dates, times and leave quantity. Plans need an end time after their start; split leave across calendar years.",
      );
    if (input.id && !this.repository.exists(input.id))
      throw new Error("This calendar entry no longer exists.");
    if (!input.id && this.repository.count() >= 5000)
      throw new Error(
        "Calendar limit reached (5,000 entries). Remove old entries first.",
      );
    let quantity = input.quantity;
    let leaveType: LeaveType | undefined;
    let yearState: CalendarState | undefined;
    if (input.kind === "leave") {
      yearState = this.repository.getState(Number(input.startDate.slice(0, 4)));
      leaveType = yearState.leaveTypes.find(
        (type) => type.id === input.leaveTypeId,
      );
      if (!leaveType) throw new Error("Choose an existing leave type.");
      if (leaveType.unit === "days") {
        const days = calendarDayCount(input.startDate, input.endDate);
        if (quantity === 0.5 && days !== 1)
          throw new Error("Half-day leave requires a single date.");
        const eligible = calendarLeaveCount(
          input.startDate,
          input.endDate,
          input.includeWeekends !== false,
          this.getState(Number(input.startDate.slice(0, 4))).entries,
        );
        if (!eligible)
          throw new Error(
            "No leave days remain after excluding holidays and selected weekends.",
          );
        quantity = quantity === 0.5 ? 0.5 : eligible;
      }
    }
    if (input.kind !== "plan") {
      const startYear = Number(input.startDate.slice(0, 4));
      const endYear = Number(input.endDate.slice(0, 4));
      const imported = Array.from(
        { length: endYear - startYear + 1 },
        (_, index) => this.imported(startYear + index),
      ).flat();
      if (
        [
          ...this.repository.listOverlapping(input.startDate, input.endDate),
          ...imported,
        ].some(
          (entry) =>
            entry.id !== input.id &&
            ["leave", "holiday"].includes(entry.kind) &&
            entry.startDate <= input.endDate &&
            entry.endDate >= input.startDate,
        )
      )
        throw new Error(
          "Leave and holiday dates cannot overlap. Choose free dates; plans may overlap.",
        );
    }
    if (leaveType && leaveType.count !== null && yearState) {
      const used = yearState.entries
        .filter(
          (entry) =>
            entry.kind === "leave" &&
            entry.startDate.slice(0, 4) === input.startDate.slice(0, 4) &&
            entry.id !== input.id &&
            entry.leaveTypeId === leaveType.id,
        )
        .reduce((sum, entry) => sum + entry.quantity, 0);
      const previousEntry = input.id
        ? this.repository
            .listByLeaveType(leaveType.id)
            .find((entry) => entry.id === input.id)
        : undefined;
      const previous =
        previousEntry?.startDate.slice(0, 4) === input.startDate.slice(0, 4)
          ? previousEntry.quantity
          : 0;
      const total = used + quantity;
      if (total > leaveType.count + 1e-9 && total > used + previous + 1e-9)
        throw new Error(
          `${leaveType.name} has ${Number(Math.max(0, leaveType.count - used).toFixed(4))} ${leaveType.unit} remaining. Reduce the leave dates or update its annual allowance.`,
        );
    }
    await this.repository.save({
      ...input,
      quantity,
      id: input.id || randomUUID(),
      title: input.title.trim(),
    });
  }
  public delete(id: string): Promise<void> {
    return this.enqueue(() => this.deleteEntry(id));
  }

  private async deleteEntry(id: string): Promise<void> {
    if (!calendarId(id) || !this.repository.exists(id))
      throw new Error("Calendar entry not found.");
    await this.repository.delete(id);
  }
  public saveType(
    input: Omit<LeaveType, "id"> & { id?: string },
  ): Promise<void> {
    return this.enqueue(() => this.saveTypeOnce(input));
  }

  private async saveTypeOnce(
    input: Omit<LeaveType, "id"> & { id?: string },
  ): Promise<void> {
    if (!validLeaveType(input))
      throw new Error(
        "Enter a leave type name, days or hours, a valid annual count and a color.",
      );
    const types = this.repository.getState(new Date().getFullYear()).leaveTypes;
    const existing = types.find((type) => type.id === input.id);
    if (
      !["days", "hours"].includes(input.unit) &&
      input.unit !== existing?.unit
    )
      throw new Error("Choose days or hours for new leave types.");
    if (input.id && !existing) throw new Error("Leave type not found.");
    if (!input.id && types.length >= 50)
      throw new Error("Leave type limit reached (50).");
    if (
      types.some(
        (type) =>
          type.id !== input.id &&
          type.name.toLowerCase() === input.name.trim().toLowerCase(),
      )
    )
      throw new Error("That leave type already exists.");
    if (
      existing &&
      existing.unit !== input.unit.trim() &&
      this.repository.usedType(existing.id)
    )
      throw new Error(
        "This unit is used by saved leave. Create a new type to use another unit.",
      );
    if (existing && input.count !== null) {
      const annualUsage = new Map<number, number>();
      for (const entry of this.repository.listByLeaveType(existing.id)) {
        const year = Number(entry.startDate.slice(0, 4));
        annualUsage.set(year, (annualUsage.get(year) ?? 0) + entry.quantity);
      }
      const highestUsage = Math.max(0, ...annualUsage.values());
      const allowanceChanged =
        existing.count === null ||
        Math.abs(input.count - existing.count) > 1e-9;
      if (input.count + 1e-9 < highestUsage && allowanceChanged)
        throw new Error(
          `Annual allowance cannot be lower than ${highestUsage} already availed in a year.`,
        );
    }
    await this.repository.saveType({
      id: input.id || randomUUID(),
      name: input.name.trim(),
      unit: input.unit.trim(),
      count: input.count,
      color: input.color,
    });
  }
  public deleteType(id: string): Promise<void> {
    return this.enqueue(() => this.deleteTypeOnce(id));
  }

  private async deleteTypeOnce(id: string): Promise<void> {
    if (!calendarId(id)) throw new Error("Leave type not found.");
    if (this.repository.usedType(id))
      throw new Error(
        "This type is used by saved leave. Update or remove those entries first.",
      );
    await this.repository.deleteType(id);
  }
}
