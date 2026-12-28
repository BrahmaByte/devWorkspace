# Work Deck — Jira, Confluence & Dev Planner

<p align="center">
  <img src="https://BrahmaByte.gallery.vsassets.io/_apis/public/gallery/publisher/BrahmaByte/extension/devdashboardv1/latest/assetbyname/Microsoft.VisualStudio.Services.Icons.Default" width="128" height="128" alt="Work Deck logo" />
</p>

A local-first dashboard for Jira, Confluence, and daily planning in VS Code on Windows, macOS, and Linux.

## Get started

1. Install [Work Deck from the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=BrahmaByte.devdashboardv1).
2. Work Deck opens in the editor when a VS Code window starts. To bring it back, click the **Work Deck** Activity Bar icon or run **Work Deck: Open Dashboard**.
3. Open **Settings** at the bottom of the navigation rail to connect Jira, Confluence, or GitHub. Use the **?** button to replay the starter guide. After an update, **What’s new** appears once.

![Work Deck screenshot carousel](assets/screenshots/carousel.gif)

[Home light](assets/screenshots/home-light.png) ·
[Home dark](assets/screenshots/home-dark.png) ·
[Jira](assets/screenshots/jira-reader.png) ·
[Calendar](assets/screenshots/calendar.png) ·
[Workspace](assets/screenshots/workspace.png) ·
[Notes](assets/screenshots/notes.png) ·
[Confluence](assets/screenshots/knowledge.png) ·
[Settings](assets/screenshots/settings.png)

## Use the dashboard

| Page | What you can do |
| --- | --- |
| **Home** | Pin sticky notes, open saved URL groups, and see your next meeting and today's schedule. Sparse or empty cards shrink automatically to keep more of your workspace in view. Overlapping meetings are marked in the schedule. Copies of the same calendar occurrence only show a conflict when another meeting overlaps. **Recent Jira tasks** shows your five most recently updated assigned issues and sprint progress. Time left counts full 24-hour days. Select an issue to highlight it on the board. **Pull requests** shows open GitHub PRs from the last 30 days awaiting your (or your team's) review and PRs you authored, sorted newest first, with status accents, merge readiness badges, author and team metadata chips, inline hover CI/CD check statuses, a changed-files diff viewer, browser links, 5-minute auto-refresh while Home is visible, and native-confirmed Approve / Request changes actions. |
| **Jira** | View To Do, In Progress, and Done. Open an issue to read details, comment, assign it, or change its status. Add local-only cards at the bottom of the board. |
| **Calendar** | Switch between Day, Week, Month, and Year. Click a date or time slot to add a plan, holiday, or leave. Use **Filters** to choose a source or entry type. |
| **Workspace** | Open saved projects in VS Code or an IDE configured in **Settings → Development**. Save command shortcuts with an optional terminal folder and browse or clone GitHub repositories. |
| **Notes** | Create, search, and edit local notes. Edits save as you type. Open or download bookmarked Confluence pages directly from the bookmark card or Focus Reader. |
| **Confluence** | Search Confluence pages by text or exact numeric ID. Select a result to read it. Use the toolbar to open **Focus Reader**, bookmark the page in Notes, or open it in your browser. Use **Download** for a local English PDF with a clickable table of contents or compressed HTML with embedded images and links. Unzip the HTML before attaching it to a chat that accepts HTML files. Open interactive macros in the browser. |

Open global search from the header or press **Ctrl+Alt+K** (**Cmd+Alt+K** on macOS). Use the back arrow or **Esc** to return. Hover over buttons for hints. A fixed bottom status bar stays pinned while scrolling and shows open PRs, open Jira tasks, upcoming leave, meeting status, and Jira, Confluence, and GitHub connectivity. Use the header theme and full-screen buttons, the bottom-right zoom controls, and card grips to arrange your dashboard and move Settings categories.

## Connect your tools

| Service | What to enter in Settings |
| --- | --- |
| **Atlassian Cloud** | Your Jira or Confluence product URL, Atlassian account email, and API token. |
| **Jira or Confluence Data Center** | The HTTPS product root, including its installation path if present, and a personal access token (PAT). |
| **GitHub.com** | A PAT with repository metadata access and Contents read permission for private clones. Authorize organization SSO if required. |

In Settings, expand **How to get a token** for Jira Data Center, Confluence Data Center or GitHub. Enter credentials in the VS Code prompts. The token prompt is masked, and Work Deck stores credentials in VS Code SecretStorage.

**Jira filters.** With blank JQL, the board shows your assigned issues in open sprints. Use **Filter** or select a **Saved filter** to populate editable JQL. Select **Apply** to run it. Work Deck restores your last successful query. Use the sync icon to refresh it or clear the JQL and apply to return to the default. Posting comments, assigning issues, and changing status require Jira permission and VS Code confirmation.

**Project launcher.** Opening Workspace checks saved projects that are open as trusted VS Code workspace folders for incoming commits using local Git credentials. The launcher fetches the tracked branch without pulling or changing your files. Checks are reused for one minute. Select the refresh icon to check again, or open a project to recheck its branch. “No upstream” means the branch has no tracking branch. For “Fetch failed”, check your network and Git authentication in a terminal.

**GitHub repositories.** In **Workspace**, refresh the repository card and choose your account or an organization. Select **Clone**, pick a local folder, and confirm. Successful clones appear in **Project launcher**. Cloning requires Git and a trusted workspace.

## Plan time and leave

- In **Leave manager**, set a type, color, and optional annual allowance. Select dates in the Planner to calculate leave automatically. **Half day** uses one date. Uncheck **Include weekends** to skip Saturdays and Sundays.
- Leave and holidays cannot overlap each other. Plans can share a date. **Leave balances** follows the Planner year. Each year starts with the full allowance, then deducts only leave booked in that year. Split cross-year leave into separate entries.
- In **Settings → Local JSON calendars**, select **Meetings and events** or **Yearly holidays**, then select **Choose file**. Work Deck never edits your source file. Files refresh when the dashboard opens and every five minutes while it stays open. Use **Planner → Filters** to choose or refresh a source.
- Opening Calendar shows planned leave and local holidays for the next weekday even without a connected calendar. Imported holidays appear only when their source is synced successfully. Friday, Saturday and Sunday look ahead to Monday.
- Select an imported holiday in the planner and choose **Remove holiday** to exclude it from Work Deck, including reminders and leave calculations. Refreshing keeps it removed. Removing and reimporting the source resets all its exclusions.

### JSON examples

**Meetings and events** requires `subject`, `start`, and `end`. You can also import an array directly or supply ISO timestamps with offsets in `startWithTimeZone` and `endWithTimeZone`. Home supports organizer and attendee details and a **Join meeting** action for HTTPS Teams or Zoom links.

```json
{
  "value": [
    {
      "subject": "Architecture review",
      "start": { "dateTime": "2026-10-12T10:00:00", "timeZone": "UTC" },
      "end": { "dateTime": "2026-10-12T10:30:00", "timeZone": "UTC" },
      "organizer": { "emailAddress": { "name": "Project lead" } },
      "attendees": [{ "emailAddress": { "name": "Developer one" } }],
      "onlineMeeting": { "joinUrl": "https://teams.microsoft.com/l/meetup-join/example" }
    }
  ]
}
```

**Yearly holidays** requires `date` and `title` for each entry. `description` is optional. Dates use `YYYY-MM-DD` and must match `year` when supplied. You can also import a plain array.

```json
{
  "year": 2026,
  "holidays": [{ "date": "2026-01-01", "title": "New Year's Day" }]
}
```

You can add up to five files. Each file can contain up to 5,000 entries and be up to 20 MB. Select an imported event to see its source.

## Back up or restore

Run **Work Deck: Create database snapshot** from the Command Palette. Work Deck keeps up to 10 snapshots in `brahmabyte.localdata/snapshots` under VS Code global storage.

Before running **Work Deck: Restore database snapshot**, close other VS Code windows using Work Deck. Restore replaces the current database and reloads VS Code. Snapshots are unencrypted local copies and exclude credentials. Keep a separate encrypted backup for disk loss.

## Troubleshooting

- **Connection or proxy errors:** Check the product root URL, credential permissions, SSO, and VPN. Open **View → Output → Work Deck Network**, then retry to see the HTTP status and connection diagnostics.
- **Corporate proxy:** Work Deck uses VS Code's proxy by default. Use **Settings → Network proxy** to configure an extension-only HTTP/HTTPS proxy with optional Basic authentication and an IT-approved CA bundle. Enter the proxy's credentials in the prompts. For NTLM, Kerberos, or SSO proxy authentication, use the VS Code-managed route when supported.
- **Dashboard unresponsive:** Run **Developer: Reload Window**, then reopen Work Deck.
