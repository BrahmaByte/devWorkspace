# Work Deck maintainer guide

## Baseline

Start from 2bbc31a (0.1.40). Run `npm ci`, then `npm run validate` on Node 22 or later.
F5 launches the extension development host. Run the checks below before and after
each UI change on the same machine, using Python 3, Playwright, Pillow and Chromium.

```sh
npm run build
python3 tests/visual/check.py before
# Make the change, then rebuild
npm run build
python3 tests/visual/check.py after --compare before
```

Captures and pixel differences stay in ignored `artifacts/visual`. Review each
changed image before accepting a new baseline. Use a fresh reference after a
browser, font or operating system change. The harness freezes the clock, replaces
the VS Code API with a message collector and disables network access. It checks
navigation rendering, calendar notices, help expanders and the import selector
in both themes. It does not prove native commands, authentication, real network
integrations or persistence work. Check those in the extension host with test data.

## Trace a change

1. The VS Code entry point in `src/extension/extension.ts` creates one panel per window.
   Hidden webviews may be destroyed. Each delivery belongs to the webview
   generation that started it. Hiding or disposing the panel blocks replies
   from earlier work. Restore state on shell readiness and coalesce overlapping
   focus refreshes, with one trailing refresh when another focus event arrives.
   It validates requests before delegating Calendar, Notes, GitHub, Workspace, Jira and Confluence operations to
   `src/extension/requests/`. The feature handlers own operation-specific
   replies. The entry point owns shared refresh callbacks and error recovery.
2. Define the message contract in `src/webview/protocol/messages.ts`. Validate all
   untrusted requests in `validation.ts` before dispatch. Test invalid input too.
3. Application services coordinate domain rules and infrastructure. Keep VS Code
   prompts and secrets outside the DOM. Use text nodes for user-provided values.
4. Storage includes SQL.js data, VS Code global state, SecretStorage and holiday
   exclusion files. Use LocalDatabase.write for database mutations and preserve
   cross-window refresh, snapshot and conflict semantics.
   On window focus, refresh database-backed views when the database revision
   changes. A revision remains pending until Notes and Home acknowledge delivery.
   Git badges and Home's schedule still refresh independently.
   A webview tracks the database revision it received. A separate panel
   refreshing the shared database cannot consume that webview's update.
   Database locks with a verifiably dead process owner can be recovered.
   Empty legacy locks and owners whose liveness cannot be verified still
   require manual recovery with all Work Deck windows closed.
   To recover, fully quit VS Code, including other windows using the same
   profile. In that profile's `User/globalStorage/brahmabyte.localdata`
   directory, rename `workspace.sqlite.lock` to `workspace.sqlite.lock.abandoned`
   if no Work Deck host is running. Leave `workspace.sqlite` and `snapshots`
   in place, then reopen VS Code.
   Startup loads project Git badges only when Workspace is the active page.
   Opening Workspace later loads them through the normal navigation handler.
   Imported calendars poll while the dashboard is visible and reload when the
   webview initializes. A disposed panel discards in-flight polling results.
5. Keep builds installable at each checkpoint. Verify the package, test a second
   window and reopen the panel before releasing. Version bumps, tags and publishing
   are separate release activities.

## Webview build

Edit assets under `src/webview/ui`. Run `npm run build` to regenerate the
packaged asset map before opening the development host. For UI-only edits,
`node scripts/build-webview.mjs` refreshes the map after the first full build.
Restart the extension host to reload the map.

The HTML shell uses double-brace slots. The script and stylesheet slots use
comment markers to keep the source valid. The build checks JavaScript syntax.
The shell inserts trusted static resources in one pass under the existing nonce.
Never interpolate remote content or credentials into templates.
The webview feature scripts currently share the main closure. ESLint checks
them together in load order. The TypeScript adapters keep existing component
test entry points until those scripts can be migrated individually.

## Visual decisions

Use `src/webview/ui/styles/tokens.css` for font stacks, type roles, theme
colors, action gradients, gaps and corner radii. Use the editor stack for code
and the UI stack for general text. Keep domain colors (calendar categories,
status and user swatches) separate from button colors. Check normal and hover
labels against both gradient endpoints and review both themes at every change.

## Settings and shared controls

Settings uses the shared card and button factories.
Change the category layout and IDE or network controls in
`src/webview/ui/features/settings.js`. The JSON calendar settings live in
`features/jsonCalendar.js`. Both call `createSettingsCard`. Token instructions
live in `components/tokenHelp.ts`. The integration forms live in `views/settings.html`. Use the shared icon sprite
for static actions and the button factory for dynamic actions. Use
`.settings-actions` for wrapping, right-aligned action rows. The Settings controller handles IDE lists and Jira and Confluence
connection messages. The GitHub controller in `features/github.js` handles
repository and connection state. Request GitHub status only after the host
message listener is registered.
An initial GitHub status reply cannot complete a pending repository operation.

For an action with an icon and text, use `createButton` from
`components/buttons.js` and pass an accessible label, text, icon name,
primary flag and callback. The icon names correspond to symbols in
`components/icons.svg`. Check the two gallery images and populated Home capture
as well as the page screenshots. The visual test compares all 19 images.
Always use distinct capture folders. The visual harness is a local development
check and is separate from `npm run validate`.

## Finding a view or interaction

Start in `src/webview/ui/views/` for static page markup. Settings and shared
dialogs still live in `index.html`. Match a template placeholder to its
`asset()` call in `src/webview/app/shell.ts`. The corresponding script slot
in `ui/main.js` determines initialization order.

- `features/hostMessages.js` registers the webview's single incoming message
  listener. Add a case for each new response type and delegate to its feature
  controller. Check shared responses such as Calendar saves and Jira connection
  changes for all intended recipients. Cover routing in
  `tests/unit/hostMessages.test.ts` and test the receiving controller separately.
  Register the listener after constructing the controllers and before sending
  startup requests.
  Route disconnected Jira state to Home and route bookmark confirmations to
  Notes here. The shell coordinates Home-to-board and Notes-to-reader actions.
- For a control that stays disabled until an operation completes, generate a
  fresh ID with `createRequestId()` on every attempt. For Calendar mutations,
  Jira sync and pagination, `trackedActions` in `protocol/messages.ts` lists
  the supported operations. The parser separates the ID from the command
  payload. Echo `parsed.correlation` on failures, including invalid payloads
  with a valid ID, and on Calendar saves. Only release the pending control
  when the operation and ID match. Unscoped protocol errors update shell
  status only. Jira still treats a full board response as authoritative.
  Notes creation has its own success and failure messages described below.
- Environment variable search lives in `features/userEnvironment.js`. It
  compares each response with the current query and displays names only.
  Keep variable values in native VS Code prompts.
- For projects and commands, `features/workspace.js` owns folder selections,
  Git badges and the current fetch revision. Its shared `workspaceItem` helper
  takes DOM nodes for badges so Search and Settings can render rows without
  accessing project state.
- For Home, `features/home.js` assembles the card renderers in `features/home/`.
  Keep URL group edit state in `urls.js`. The shell sends meeting updates to
  `renderCalendarCards` so a refresh does not rebuild unrelated cards.
  Only a successful `urls.saved` response finishes an outstanding save.
- For Jira, start in `features/jiraBoard.js`. Its parts run inside the board
  controller in `main.js`. Edit `jiraBoard/filters.js` for local search and JQL,
  `savedFilters.js` for saved queries, `actions.js` for forms, `messages.js` for
  paging and host responses, and `render.js` for cards. Local updates and
  Home highlights redraw the board without completing an in-flight sync.
  Issue details live in `jiraDetail.js`. The issue reader
  keeps its active issue, comment drafts and pending workflow actions in
  `jiraReader/`. Check the issue key before applying a response to the dialog.
- For Calendar, use `features/calendar.js` as an index of the view,
  navigation, notice and editor files. Calendar state and save confirmations
  update both the view and JSON import settings. Source-only responses go
  directly to `jsonCalendar.js` without refreshing the active calendar.
- For Knowledge, start in `features/knowledgeReader/messages.js` for incoming
  responses or `actions.js` for search and connection events. The shell opens
  the Knowledge reader when Notes requests a bookmark. Changes to
  `richContent.js` also affect Jira. Keep the element and media allowlists
  aligned with the extension's sanitizer.
- For navigation, `features/navigation.js` owns the current page, the Search
  return page and keyboard focus. Header clicks flush note edits before asking
  the host to switch pages. Back and Escape restore the previous page immediately.
- For Notes, use the methods returned by `features/notes.js`. Search passes
  a note ID to `openById`. Bookmark confirmations can arrive before or after
  the Notes payload. Keep the save queue and selected draft
  private to Notes. See `notes/editor.js` for save requests and
  `notes/messages.js` for acknowledgement and refresh handling.
  A new draft uses a 32-character hexadecimal request ID until the extension
  returns its database ID. Echo the request ID on both `notes.created` and
  `notes.createFailed`. Only the matching draft can claim the returned ID.
  Switching drafts detaches the editor but keeps queued edits with their
  original request. Test both reply orders in `tests/unit/noteCreation.test.ts`.
- For global search, `features/search.js` owns result rendering and query
  submission. The host acknowledges page selections through `shell.state`.
- For onboarding and release highlights, edit `features/walkthrough/steps.js`.
  Navigation and focus restoration live in the adjacent `controller.js`.

Home, Calendar, the Jira board and reader, Knowledge, Notes and Walkthrough use single-level `/* @part name */`
directives. Add the file in the matching feature directory and insert its
directive where the code should run. Build and lint both use
`scripts/webview-source.mjs` to expand parts in order. Parts share scope,
so check for naming collisions and dependencies on later declarations.

## Contributor verification

Run `npm run validate` before committing a milestone. This checks formatting,
lint, types, tests, and the VSIX. Use the offline Chromium comparison above
for Webview interactions. Record capture differences and keep the original
baseline for follow-up comparisons.

In the Extension Development Host, use a throwaway profile to test dashboard
startup, editor-tab reuse, and native dialogs. Open a second window using the
same profile to check that saved data appears on focus and that a stale edit
cannot overwrite a newer edit. Use test integrations for authenticated Jira,
Confluence, and GitHub checks. Test corporate proxy negotiation on the target
networks and operating systems.

For release review, record the commit, VSIX version, test results, and any
unverified environments. The offline harness does not verify credentials,
system dialogs, or proxy negotiation. Local packaging does not exercise
GitHub Actions or Marketplace publishing.

## Dashboard card layout

Use stable layout group and card keys in the view markup. An existing article
ID can serve as its card key. Keep legacy aliases when changing a persisted key.
The card layout controller adds shared header alignment and grips, restores sizes
and order, and saves only manual changes.

Confluence PDF export embeds bundled Noto Sans fonts under the SIL Open Font
License, with Arabic and Devanagari fallback for body text. Install Poppler locally to run the PDF text extraction assertions.
Linux CI installs Poppler before validation.
