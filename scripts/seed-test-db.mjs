import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { LocalDatabase } from "../dist/src/infrastructure/database/localDatabase.js";

const root = resolve(process.argv[2] || ".test-data");
const dbPath = join(
  root,
  "vscode-profile",
  "User",
  "globalStorage",
  "brahmabyte.localdata",
  "workspace.sqlite",
);
mkdirSync(dirname(dbPath), { recursive: true });
rmSync(dbPath, { force: true });

const now = new Date();
const iso = (d) => d.toISOString();
const dayOffset = (days) => {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};
const today = dayOffset(0);
const year = now.getFullYear();

const db = await LocalDatabase.open(dbPath);
await db.write(() => {
  // Notes & sticky notes
  const notes = [
    [
      "note-1",
      "Release 0.1.43 checklist",
      "Verify Home, Jira board, Calendar leave balances, Knowledge PDF export, and Workspace shortcuts.",
      1,
      0,
    ],
    [
      "note-2",
      "Sprint retro talking points",
      "1. Faster CI on Windows\n2. Smaller VSIX after removing bundled CJK fonts\n3. Proxy header fix",
      0,
      0,
    ],
    [
      "note-3",
      "Confluence bookmark: Architecture",
      "Confluence page: https://wiki.example.test/pages/101 (ID: 101)",
      0,
      0,
    ],
  ];
  for (const [id, title, content, pinned, archived] of notes) {
    db.run(
      "INSERT INTO notes(id,title,content,is_pinned,is_archived,created_at,updated_at) VALUES(?,?,?,?,?,?,?);",
      [id, title, content, pinned, archived, iso(now), iso(now)],
    );
  }
  const stickies = [
    ["sticky-1", "Check PR #2 CI status before tagging", "yellow", 0],
    ["sticky-2", "Prep demo for 2pm architecture review", "blue", 1],
    ["sticky-3", "Book annual leave for next month", "green", 2],
  ];
  for (const [id, content, color, order] of stickies) {
    db.run(
      "INSERT INTO sticky_notes(id,content,color,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?);",
      [id, content, color, order, iso(now), iso(now)],
    );
  }

  // URL groups
  db.run(
    "INSERT INTO url_groups(id,name,urls_json,created_at,updated_at) VALUES(?,?,?,?,?);",
    [
      "group-1",
      "Daily Links",
      JSON.stringify([
        { label: "GitHub", url: "https://github.com/BrahmaByte/devWorkspace" },
        { label: "Status", url: "https://www.githubstatus.com" },
      ]),
      iso(now),
      iso(now),
    ],
  );

  // Projects & commands
  const workspacePath = resolve(process.cwd());
  db.run(
    "INSERT INTO projects(id,name,local_path,preferred_ide,jira_project_key,is_favourite,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?);",
    ["proj-1", "Work Deck", workspacePath, null, "WD", 1, iso(now), iso(now)],
  );
  db.run(
    "INSERT INTO project_commands(id,project_id,name,command,platform,shell,working_directory,confirmation_policy) VALUES(?,?,?,?,?,?,?,?);",
    [
      "cmd-1",
      "proj-1",
      "Run unit tests",
      "npm test",
      "any",
      "default",
      null,
      "dangerous",
    ],
  );
  db.run(
    "INSERT INTO project_commands(id,project_id,name,command,platform,shell,working_directory,confirmation_policy) VALUES(?,?,?,?,?,?,?,?);",
    [
      "cmd-2",
      null,
      "Git status",
      "git status -s",
      "any",
      "default",
      null,
      "never",
    ],
  );

  // Jira local cards & cached issues (fake data only, no credentials)
  const localCards = [
    ["local-1", "Smoke test Home & Calendar layouts", "todo"],
    ["local-2", "Verify Confluence English PDF download", "in_progress"],
    ["local-3", "Review VSIX size reduction", "done"],
  ];
  for (const [id, summary, status] of localCards) {
    db.run(
      "INSERT INTO jira_local_cards(id,summary,status,created_at,updated_at) VALUES(?,?,?,?,?);",
      [id, summary, status, iso(now), iso(now)],
    );
  }
  db.run(
    "INSERT INTO jira_connections(id,base_url,display_name,created_at,updated_at) VALUES(?,?,?,?,?);",
    [
      "jira-1",
      "https://jira.example.test",
      "Demo Jira (offline cache)",
      iso(now),
      iso(now),
    ],
  );
  const issues = [
    [
      "issue-1",
      "1001",
      "WD-101",
      "Verify release notes and update tour",
      "To Do",
    ],
    [
      "issue-2",
      "1002",
      "WD-102",
      "Test proxy repeated response headers",
      "In Progress",
    ],
    ["issue-3", "1003", "WD-103", "Confirm Helvetica PDF export", "Done"],
  ];
  for (const [id, extId, key, summary, status] of issues) {
    db.run(
      "INSERT INTO jira_issue_cache(id,connection_id,external_id,issue_key,summary,status,updated_at) VALUES(?,?,?,?,?,?,?);",
      [id, "jira-1", extId, key, summary, status, iso(now)],
    );
  }

  // Confluence cached pages (fake data only, no credentials)
  db.run(
    "INSERT INTO confluence_connections(id,base_url,display_name,created_at,updated_at) VALUES(?,?,?,?,?);",
    [
      "conf-1",
      "https://wiki.example.test",
      "Demo Confluence (offline cache)",
      iso(now),
      iso(now),
    ],
  );
  db.run(
    "INSERT INTO confluence_page_cache(id,connection_id,external_id,title,web_url,updated_at) VALUES(?,?,?,?,?,?);",
    [
      "page-1",
      "conf-1",
      "101",
      "Work Deck Architecture Overview",
      "https://wiki.example.test/pages/101",
      iso(now),
    ],
  );

  // Calendar leave types & entries (plans, holidays, leave)
  db.run(
    "INSERT INTO calendar_leave_types(id,name,unit,allowance,color,custom_color) VALUES(?,?,?,?,?,?);",
    ["lt-annual", "Annual Leave", "days", 20, "blue", "#2563eb"],
  );
  db.run(
    "INSERT INTO calendar_leave_types(id,name,unit,allowance,color,custom_color) VALUES(?,?,?,?,?,?);",
    ["lt-sick", "Sick Leave", "days", 10, "teal", "#0d9488"],
  );
  const calendarEntries = [
    {
      id: "cal-plan-1",
      kind: "plan",
      title: "Release verification",
      startDate: today,
      endDate: today,
      startTime: "10:00",
      endTime: "11:00",
      notes: "Run through all Work Deck tabs",
    },
    {
      id: "cal-plan-2",
      kind: "plan",
      title: "Team sync",
      startDate: today,
      endDate: today,
      startTime: "10:30",
      endTime: "11:30",
      notes: "Overlaps with release verification to test conflict marker",
    },
    {
      id: "cal-leave-1",
      kind: "leave",
      title: "Long weekend",
      startDate: dayOffset(3),
      endDate: dayOffset(4),
      leaveTypeId: "lt-annual",
      amount: 2,
      unit: "days",
      includeWeekends: true,
    },
    {
      id: "cal-holiday-1",
      kind: "holiday",
      title: "Company Recharge Day",
      startDate: dayOffset(7),
      endDate: dayOffset(7),
      color: "#d97706",
    },
  ];
  for (const entry of calendarEntries) {
    db.run(
      "INSERT INTO calendar_entries(id,start_date,end_date,leave_type_id,data) VALUES(?,?,?,?,?);",
      [
        entry.id,
        entry.startDate,
        entry.endDate,
        entry.leaveTypeId ?? null,
        JSON.stringify(entry),
      ],
    );
  }
});
db.close();

// Sample local JSON calendars for Settings -> Local JSON calendars
const meetingsPath = join(root, "meetings.json");
writeFileSync(
  meetingsPath,
  JSON.stringify(
    {
      value: [
        {
          subject: "Morning Standup",
          start: { dateTime: `${today}T09:30:00`, timeZone: "UTC" },
          end: { dateTime: `${today}T09:45:00`, timeZone: "UTC" },
          organizer: { emailAddress: { name: "Engineering Lead" } },
          onlineMeeting: {
            joinUrl: "https://teams.microsoft.com/l/meetup-join/demo-standup",
          },
        },
        {
          subject: "Architecture Review",
          start: { dateTime: `${today}T14:00:00`, timeZone: "UTC" },
          end: { dateTime: `${today}T15:00:00`, timeZone: "UTC" },
          organizer: { emailAddress: { name: "Principal Engineer" } },
          attendees: [{ emailAddress: { name: "Developer One" } }],
          onlineMeeting: {
            joinUrl: "https://zoom.us/j/1234567890",
          },
        },
      ],
    },
    null,
    2,
  ),
);

const holidaysPath = join(root, "holidays.json");
writeFileSync(
  holidaysPath,
  JSON.stringify(
    {
      year,
      holidays: [
        { date: `${year}-01-01`, title: "New Year's Day" },
        { date: `${year}-12-25`, title: "Christmas Day" },
      ],
    },
    null,
    2,
  ),
);

process.stdout.write(`Seeded test database: ${dbPath}\n`);
process.stdout.write(`Sample meetings JSON: ${meetingsPath}\n`);
process.stdout.write(`Sample holidays JSON: ${holidaysPath}\n`);
process.stdout.write(
  `\nLaunch isolated Extension Development Host:\n  code --new-window --user-data-dir "${join(root, "vscode-profile")}" --extensionDevelopmentPath="${resolve(process.cwd())}" "${resolve(process.cwd())}"\n`,
);
