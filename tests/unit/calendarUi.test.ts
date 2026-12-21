import assert from "node:assert/strict";
import { it } from "node:test";
import { runInNewContext } from "node:vm";
import {
  calendarHtml,
  calendarScript,
} from "../../src/webview/app/calendarScript";

void it("navigates calendar views, retains failed drafts and keeps leave units separate", () => {
  class Element {
    public value = "";
    public open = false;
    public prevented = false;
    public parentElement: Element = this;
    public showModal(): void {
      this.open = true;
    }
    public close(): void {
      this.open = false;
    }
    public checked = false;
    public step = "";
    public hidden = false;
    public disabled = false;
    public required = false;
    public textContent = "";
    public className = "";
    public dataset: Record<string, string> = {};
    public style: Record<
      string,
      string | ((name: string, value: string) => void)
    > = {
      setProperty: (name, value) => {
        this.style[name] = value;
      },
    };
    public children: Element[] = [];
    public scrollTop = 0;
    public classList = { toggle: () => {} };
    public listeners = new Map<
      string,
      (event: { preventDefault(): void }) => void
    >();
    public append(...elements: Element[]): void {
      this.children.push(...elements);
    }
    public replaceChildren(...elements: Element[]): void {
      this.children = elements;
    }
    public setAttribute(): void {}
    public focus(): void {}
    public addEventListener(
      name: string,
      listener: (event: { preventDefault(): void }) => void,
    ): void {
      this.listeners.set(name, listener);
    }
    public fire(name: string): void {
      this.prevented = false;
      this.listeners.get(name)?.({
        preventDefault: () => {
          this.prevented = true;
        },
      });
    }
  }
  const elements = new Map<string, Element>();
  const get = (key: string) => {
    if (!elements.has(key)) elements.set(key, new Element());
    return elements.get(key)!;
  };
  const calendarEvents = (element = get("#calendar-body")): Element[] =>
    element.children.flatMap((child) =>
      child.className === "calendar-event" ? [child] : calendarEvents(child),
    );
  assert.doesNotMatch(calendarHtml, /calendar-agenda/u);
  assert.match(
    calendarHtml,
    /<details id="calendar-filter-menu"[\s\S]*?id="calendar-source-select"[\s\S]*?<\/details>/u,
  );
  const fields = new Map<string, Element>();
  const field = (name: string) => {
    if (!fields.has(name)) fields.set(name, new Element());
    return fields.get(name)!;
  };
  const form = get("#calendar-form");
  Object.assign(form, {
    elements: { namedItem: field },
    reset: () => {
      fields.forEach((element) => (element.value = ""));
      field("kind").value = "plan";
      field("includeWeekends").checked = true;
      field("color").value = "#3378e6";
    },
  });
  const typeForm = get("#calendar-type-form");
  Object.assign(typeForm, {
    elements: { namedItem: (name: string) => get("type-" + name) },
    reset: () => {},
  });
  const views = ["day", "week", "month", "year"].map((view) => {
    const button = new Element();
    button.dataset.calendarView = view;
    return button;
  });
  const root = {
    querySelector: get,
    querySelectorAll: (selector: string) =>
      selector === "[data-calendar-view]" ? views : [],
  };
  let nextId = 0;
  const requests: {
    type: string;
    requestId?: string;
    year: number;
    entry?: unknown;
  }[] = [];
  const receive = runInNewContext(
    calendarScript + "\ncalendarController.receive;",
    {
      document: {
        querySelector: () => root,
        createElement: () => new Element(),
      },
      createRequestId: () => String(++nextId).padStart(32, "0"),
      savedState: {},
      vscode: {
        setState() {},
        postMessage: (request: {
          type: string;
          year: number;
          entry?: unknown;
        }) => requests.push(request),
      },
      iconButton: (_icon: string, _title: string, action: () => void) => {
        const button = new Element();
        button.addEventListener("click", action);
        return button;
      },
      window: { addEventListener: () => {} },
    },
  ) as (message: unknown) => void;
  const correlation = () => {
    const last = requests.at(-1)!;
    assert.ok(last.requestId);
    return { requestType: last.type, requestId: last.requestId };
  };
  const onMessage = ({ data }: { data: unknown }) => receive(data);
  assert.equal(get("#calendar-filter-panel").children[0]?.children.length, 4);
  onMessage({ data: { type: "shell.state", page: "calendar" } });
  const year = requests.find(
    (request) => request.type === "calendar.refresh",
  )!.year;
  const today = new Date(),
    date = [
      year,
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
  const annual = "00000000-0000-4000-8000-000000000001",
    hourly = "00000000-0000-4000-8000-000000000002";
  onMessage({
    data: {
      type: "calendar.state",
      state: {
        year,
        leaveTypes: [
          {
            id: annual,
            name: "Annual",
            unit: "days",
            count: 20,
            color: "teal",
          },
          {
            id: hourly,
            name: "Appointment",
            unit: "hours",
            count: 8,
            color: "pink",
          },
        ],
        sources: [
          {
            id: "00000000-0000-4000-8000-000000000003",
            name: "Imported events",
            format: "json",
            color: "#3378e6",
            holidays: false,
          },
        ],
        entries: [
          {
            id: "a",
            kind: "leave",
            title: "Half day",
            startDate: date,
            endDate: date,
            startTime: "",
            endTime: "",
            leaveTypeId: annual,
            quantity: 0.5,
          },
          {
            id: "b",
            kind: "leave",
            title: "Appointment",
            startDate: date,
            endDate: date,
            startTime: "",
            endTime: "",
            leaveTypeId: hourly,
            quantity: 2,
          },
          {
            id: "meeting",
            kind: "event",
            sourceId: "00000000-0000-4000-8000-000000000003",
            sourceName: "Imported events",
            title: "Team meeting",
            startDate: date,
            endDate: date,
            startTime: "10:00",
            endTime: "11:00",
            color: "#3378e6",
          },
        ],
      },
    },
  });
  assert.deepEqual(
    get("#calendar-totals").children.map((child) =>
      child.children.map((cell) => cell.textContent),
    ),
    [
      ["Annual (days)", "20", "0.5", "19.5"],
      ["Appointment (hours)", "8", "2", "6"],
    ],
  );
  assert.equal(
    get("#calendar-source-select").children[0]?.textContent,
    "All sources",
  );
  assert.equal(calendarEvents().length, 3);
  get("#calendar-source-select").value = "00000000-0000-4000-8000-000000000003";
  get("#calendar-source-select").fire("change");
  assert.equal(calendarEvents().length, 1);
  get("#calendar-source-select").value = "";
  get("#calendar-source-select").fire("change");
  assert.equal(calendarEvents().length, 3);
  get("#calendar-add").fire("click");
  assert.equal(get("#calendar-entry-dialog").open, true);
  assert.equal(field("startDate").value, date);
  get("#calendar-dialog-close").fire("click");
  assert.equal(get("#calendar-entry-dialog").open, false);
  views[2]!.fire("click");
  get("#calendar-type-list").children[1]!.children[1]!.fire("click");
  assert.equal(get("type-count").step, "any");
  assert.equal(get("type-color").value, "#d65b79");
  assert.equal(get("#calendar-body").children[0]!.children.length, 49);
  views[3]!.fire("click");
  assert.equal(get("#calendar-body").children[0]!.children.length, 12);
  views[0]!.fire("click");
  const dayColumn =
    get("#calendar-body").children[0]!.children[0]!.children[5]!;
  dayColumn.children[10]!.fire("click");
  assert.equal(get("#calendar-entry-dialog").open, true);
  assert.equal(field("startTime").value, "10:00");
  assert.equal(field("endTime").value, "11:00");
  assert.equal(
    get("#calendar-body").children[0]!.children[0]!.className,
    "calendar-days day",
  );
  views[1]!.fire("click");
  field("kind").value = "leave";
  field("kind").fire("change");
  assert.equal(get("#calendar-times").hidden, true);
  assert.equal(get("#calendar-leave").hidden, false);
  field("title").value = "Keep this draft";
  field("leaveTypeId").value = annual;
  field("leaveTypeId").fire("change");
  assert.equal(field("quantity").required, false);
  assert.equal(field("quantity").disabled, true);
  assert.equal(get("#calendar-leave-quantity").hidden, true);
  field("quantity").value = "";
  for (const [start, end, expected] of [
    ["2026-10-08", "2026-10-08", 1],
    ["2026-01-31", "2026-02-02", 3],
    ["2024-02-28", "2024-03-01", 3],
    ["2026-03-07", "2026-03-09", 3],
    ["2026-10-31", "2026-11-02", 3],
  ] as const) {
    field("startDate").value = start;
    field("startDate").fire("change");
    field("endDate").value = end;
    field("endDate").fire("change");
    form.fire("submit");
    get("#calendar-dialog-close").fire("click");
    assert.equal(get("#calendar-entry-dialog").open, true);
    get("#calendar-entry-dialog").fire("cancel");
    assert.equal(get("#calendar-entry-dialog").prevented, true);
    assert.equal(
      (requests.at(-1)?.entry as { quantity: number }).quantity,
      expected,
    );
    onMessage({
      data: {
        type: "calendar.error",
        correlation: correlation(),
        message: "Retain draft",
      },
    });
    assert.equal(get("#calendar-entry-dialog").open, true);
    assert.equal(field("quantity").disabled, true);
  }
  field("startDate").value = date;
  field("startDate").fire("change");
  field("includeWeekends").checked = false;
  field("startDate").value = "2026-10-09";
  field("endDate").value = "2026-10-12";
  field("includeWeekends").fire("change");
  form.fire("submit");
  assert.equal((requests.at(-1)?.entry as { quantity: number }).quantity, 2);
  assert.equal(
    (requests.at(-1)?.entry as { includeWeekends: boolean }).includeWeekends,
    false,
  );
  onMessage({
    data: {
      type: "calendar.error",
      correlation: correlation(),
      message: "Retain draft",
    },
  });
  field("startDate").value = "2026-10-10";
  field("endDate").value = "2026-10-11";
  const beforeWeekend = requests.length;
  form.fire("submit");
  assert.equal(requests.length, beforeWeekend);
  field("includeWeekends").checked = true;
  // Moving the start beyond a stale end selects a single date automatically.
  field("startDate").value = "2026-12-20";
  field("startDate").fire("change");
  assert.equal(field("endDate").value, "2026-12-20");
  field("startDate").value = "2026-12-18";
  field("startDate").fire("change");
  assert.equal(field("endDate").value, "2026-12-18");
  field("endDate").value = "2026-12-22";
  field("endDate").fire("change");
  field("startDate").value = "2026-12-17";
  field("startDate").fire("change");
  assert.equal(field("endDate").value, "2026-12-22");
  field("startDate").value = "2026-12-20";
  field("startDate").fire("change");
  const beforeInvalid = requests.length;
  field("endDate").value = "2026-12-19";
  field("endDate").fire("change");
  form.fire("submit");
  assert.equal(requests.length, beforeInvalid);
  field("endDate").value = "2027-01-01";
  field("endDate").fire("change");
  form.fire("submit");
  assert.equal(requests.length, beforeInvalid);
  field("startDate").value = date;
  field("endDate").value = date;
  field("leaveTypeId").value = hourly;
  field("leaveDuration").value = "half";
  field("leaveTypeId").fire("change");
  assert.equal(field("leaveDuration").value, "full");
  assert.equal(field("quantity").required, true);
  assert.equal(field("quantity").disabled, false);
  assert.equal(get("#calendar-leave-duration").hidden, true);
  field("quantity").value = "2.25";
  form.fire("submit");
  assert.equal((requests.at(-1)?.entry as { quantity: number }).quantity, 2.25);
  onMessage({
    data: {
      type: "calendar.error",
      correlation: correlation(),
      message: "Retain draft",
    },
  });
  assert.equal(field("quantity").disabled, false);
  field("kind").value = "plan";
  field("kind").fire("change");
  assert.equal(field("quantity").required, false);
  assert.equal(field("quantity").disabled, true);
  field("kind").value = "leave";
  field("kind").fire("change");
  field("leaveTypeId").value = annual;
  field("leaveTypeId").fire("change");
  field("leaveDuration").value = "half";
  field("leaveDuration").fire("change");
  assert.equal(field("endDate").value, date);
  form.fire("submit");
  assert.equal(requests.at(-1)?.type, "calendar.save");
  assert.equal((requests.at(-1)?.entry as { quantity: number }).quantity, 0.5);
  onMessage({
    data: {
      type: "calendar.error",
      correlation: correlation(),
      message: "Save failed",
    },
  });
  assert.equal(field("title").value, "Keep this draft");
  assert.equal(get("#calendar-status").textContent, "Save failed");
  field("endDate").value = "2026-12-31";
  field("endDate").fire("change");
  assert.equal(field("leaveDuration").value, "full");
  const state = {
    year,
    leaveTypes: [
      { id: annual, name: "Annual", unit: "days", count: 20, color: "#824acb" },
    ],
    entries: [
      {
        id: "a",
        kind: "leave",
        title: "Edited leave",
        startDate: date,
        endDate: date,
        startTime: "",
        endTime: "",
        leaveTypeId: annual,
        quantity: 2,
        color: "blue",
      },
    ],
  };
  onMessage({ data: { type: "calendar.state", state } });
  const notice = get("#calendar-next-workday");
  const reenter = () => {
    onMessage({ data: { type: "shell.state", page: "home" } });
    onMessage({ data: { type: "shell.state", page: "calendar" } });
    assert.equal(requests.at(-1)?.type, "calendar.refresh");
  };
  reenter();
  onMessage({
    data: {
      type: "calendar.state",
      state: {
        ...state,
        nextWorkday: { date: "2027-01-04", items: ["Holiday · Office closed"] },
      },
    },
  });
  assert.equal(notice.hidden, false);
  assert.equal(notice.children[1]?.textContent, "Holiday · Office closed");
  const before = requests.length;
  reenter();
  assert.ok(requests.length > before);
  onMessage({ data: { type: "calendar.state", state } });
  assert.equal(notice.hidden, true);
  assert.equal(notice.children.length, 0);

  assert.equal(
    get("#calendar-totals").children[0]?.children[3]?.textContent,
    "18",
  );
  assert.equal(calendarEvents()[0]?.dataset.color, "#824acb");
  assert.equal(calendarEvents()[0]?.style["--event-color"], "#824acb");
  assert.equal(calendarEvents()[0]?.textContent, "Edited leave");
  onMessage({
    data: {
      type: "calendar.state",
      state: {
        ...state,
        leaveTypes: [{ ...state.leaveTypes[0], count: 1 }],
      },
    },
  });
  assert.equal(
    get("#calendar-totals").children[0]?.children[3]?.textContent,
    "Overbooked by 1",
  );
  assert.equal(
    get("#calendar-totals").children[0]?.children[3]?.className,
    "calendar-overbooked",
  );
  onMessage({ data: { type: "calendar.state", state } });
  field("kind").value = "holiday";
  field("kind").fire("change");
  assert.equal(field("color").value, "#e29b30");
  onMessage({
    data: {
      type: "calendar.state",
      state: {
        ...state,
        entries: [
          ...state.entries,
          {
            ...state.entries[0],
            id: "holiday",
            kind: "holiday",
            title: "Holiday",
            color: "#e29b30",
            leaveTypeId: "",
            quantity: 0,
          },
        ],
      },
    },
  });
  const holidayButton = calendarEvents().find(
    (child) => child.dataset.kind === "holiday",
  )!;
  assert.equal(holidayButton.style["--event-color"], "#e29b30");
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const nextDate = [
    tomorrow.getFullYear(),
    String(tomorrow.getMonth() + 1).padStart(2, "0"),
    String(tomorrow.getDate()).padStart(2, "0"),
  ].join("-");
  onMessage({
    data: {
      type: "calendar.state",
      state: {
        ...state,
        entries: [
          ...state.entries,
          {
            ...state.entries[0],
            id: "overnight",
            kind: "event",
            title: "Overnight",
            startDate: date,
            endDate: nextDate,
            startTime: "23:30",
            endTime: "00:30",
            sourceId: "fake-source",
            sourceName: "Private calendar",
          },
        ],
      },
    },
  });
  views[0]!.fire("click");
  assert.ok(
    calendarEvents().some(
      (event) => event.textContent === "Overnight · 23:30–24:00",
    ),
  );
  get("#calendar-next").fire("click");
  assert.ok(
    calendarEvents().some(
      (event) => event.textContent === "Overnight · 00:00–00:30",
    ),
  );
  get("#calendar-prev").fire("click");
  onMessage({
    data: {
      type: "calendar.state",
      state: {
        ...state,
        entries: [
          ...state.entries,
          {
            ...state.entries[0],
            id: "holiday",
            kind: "holiday",
            title: "Holiday",
            color: "#e29b30",
          },
        ],
      },
    },
  });
  views[3]!.fire("click");
  const months = get("#calendar-body").children[0]!.children;
  const markedDays = months
    .flatMap((month) => month.children[1]!.children)
    .filter((day) => day.dataset.holiday);
  assert.ok(
    markedDays.some(
      (day) =>
        day.dataset.holiday === "true" &&
        typeof day.style.background === "string" &&
        day.style.background.includes("#e29b30"),
    ),
  );
  assert.ok(
    months.some((month) =>
      month.children[2]!.children.some(
        (entry) =>
          entry.dataset.kind === "leave" &&
          entry.style["--event-color"] === "#824acb",
      ),
    ),
  );
  onMessage({
    data: { type: "calendar.state", state: { ...state, entries: [] } },
  });
  assert.equal(
    get("#calendar-totals").children[0]?.children[3]?.textContent,
    "20",
  );
  onMessage({ data: { type: "calendar.state", state } });
  assert.equal(
    get("#calendar-totals-heading").textContent,
    `Leave balances · ${year}`,
  );
  get("#calendar-next").fire("click");
  assert.equal(
    get("#calendar-totals-heading").textContent,
    `Leave balances · ${year + 1}`,
  );
  assert.equal(get("#calendar-totals").children.length, 0);
  assert.equal(
    get("#calendar-balances-empty").textContent,
    "Loading leave balances…",
  );
  assert.ok(
    requests.some(
      (request) =>
        request.type === "calendar.refresh" && request.year === year + 1,
    ),
  );
  onMessage({
    data: {
      type: "calendar.state",
      state: { ...state, year: year + 1, entries: [] },
    },
  });
  assert.equal(
    get("#calendar-totals").children[0]?.children[2]?.textContent,
    "0",
  );
  assert.equal(
    get("#calendar-totals").children[0]?.children[3]?.textContent,
    "20",
  );
  get("#calendar-prev").fire("click");
  assert.equal(
    get("#calendar-totals-heading").textContent,
    `Leave balances · ${year}`,
  );
  assert.equal(
    get("#calendar-totals").children[0]?.children[3]?.textContent,
    "18",
  );
  onMessage({ data: { type: "calendar.invalidated" } });
  assert.deepEqual(
    [requests.at(-1)?.type, requests.at(-1)?.year],
    ["calendar.refresh", year],
  );
  onMessage({ data: { type: "calendar.state", state } });
  const beforeNext = requests.length;
  get("#calendar-next").fire("click");
  assert.ok(
    requests
      .slice(beforeNext)
      .some((r) => r.type === "calendar.refresh" && r.year === year + 1),
  );
  onMessage({
    data: {
      type: "calendar.state",
      state: { ...state, year: year + 1, entries: [] },
    },
  });
  get("#calendar-prev").fire("click");
  for (const offset of [2, 3, 4]) {
    onMessage({
      data: {
        type: "calendar.state",
        state: { ...state, year: year + offset, entries: [] },
      },
    });
  }
  assert.equal(
    get("#calendar-totals-heading").textContent,
    `Leave balances · ${year}`,
  );
  assert.equal(get("#calendar-balances-empty").hidden, true);
  assert.equal(
    get("#calendar-totals").children[0]?.children[3]?.textContent,
    "18",
  );
  const yearDate = months[0]!.children[1]!.children.find(
    (day) => !!day.listeners.get("click"),
  )!;
  yearDate.fire("click");
  assert.equal(get("#calendar-entry-dialog").open, true);
  assert.equal(field("startDate").value.slice(5, 7), "01");
  get("#calendar-cancel").fire("click");
  assert.equal(get("#calendar-entry-dialog").open, false);
  views[2]!.fire("click");
  get("#calendar-body").children[0]!.children[7]!.children[0]!.fire("click");
  assert.equal(get("#calendar-entry-dialog").open, true);
  field("title").value = "Plan";
  form.fire("submit");
  const current = correlation();
  const saved = { type: "calendar.saved", state: { ...state, entries: [] } };
  for (const data of [
    {
      type: "protocol.error",
      correlation: { ...current, requestType: "jira.more" },
    },
    { type: "calendar.error", correlation: { ...current, requestId: "stale" } },
    { type: "calendar.error", message: "Background refresh failed" },
    saved,
    { ...saved, correlation: { ...current, requestId: "stale" } },
  ]) {
    onMessage({ data });
    get("#calendar-cancel").fire("click");
    assert.equal(get("#calendar-entry-dialog").open, true);
    assert.equal(field("title").value, "Plan");
  }
  onMessage({
    data: {
      type: "protocol.error",
      correlation: current,
      message: "Try again",
    },
  });
  assert.equal(get("#calendar-status").textContent, "Try again");
  form.fire("submit");
  const retry = correlation();
  assert.notEqual(retry.requestId, current.requestId);
  onMessage({ data: { ...saved, correlation: current } });
  assert.equal(get("#calendar-entry-dialog").open, true);
  onMessage({ data: { ...saved, correlation: retry } });
  assert.equal(get("#calendar-entry-dialog").open, false);
});
