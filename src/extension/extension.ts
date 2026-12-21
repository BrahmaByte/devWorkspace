import { HolidayExclusions } from "../infrastructure/calendar/holidayExclusions";
import * as vscode from "vscode";
import { basename } from "node:path";

import { NoteService } from "../application/services/noteService";
import { CalendarService } from "../application/services/calendarService";
import {
  JsonCalendarService,
  maxJsonCalendarBytes,
} from "../application/services/jsonCalendarService";
import {
  GitHubService,
  GitHubError,
} from "../application/services/githubService";
import type { GitHubState } from "../domain/github";
import {
  findMeetingConflicts,
  homeMeetings,
  meetingDuration,
} from "../domain/home/schedule";
import { VscodeGitHubClone } from "../infrastructure/vscode/vscodeGitHubClone";
import { CalendarRepository } from "../infrastructure/database/calendarRepository";
import {
  walkthroughMode,
  walkthroughVersionKey,
} from "../application/services/walkthrough";
import { ConfluenceService } from "../application/services/confluenceService";
import { CommandExecutionService } from "../application/services/commandExecutionService";
import { GitBranchService } from "../application/services/gitBranchService";
import { HomeService } from "../application/services/homeService";
import {
  ConfluenceCacheSearchProvider,
  JiraCacheSearchProvider,
  LocalSearchProvider,
  SearchService,
} from "../application/services/searchService";
import { SelectedPathAuthorizer } from "../application/services/pathAuthorizationService";
import {
  connectionErrorMessage,
  shouldOfferProxySettings,
} from "../application/services/integrationError";
import {
  JiraBoardRequestSuperseded,
  JiraService,
} from "../application/services/jiraService";
import { jiraQuickFilters } from "../domain/jira/models";
import { isAtlassianCloud } from "../application/services/atlassianAuth";
import { WorkspaceService } from "../application/services/workspaceService";
import { UrlGroupService } from "../application/services/urlGroupService";
import { DeveloperApplicationService } from "../application/services/developerApplicationService";
import { prepareDatabasePath } from "../infrastructure/database/location";
import {
  DatabaseWriteConflict,
  LocalDatabase,
} from "../infrastructure/database/localDatabase";
import {
  UserEnvironment,
  UserEnvironmentError,
  validateEnvironmentName,
} from "../platform/userEnvironment";
import { NoteRepository } from "../infrastructure/database/noteRepository";
import { ConfluenceRepository } from "../infrastructure/database/confluenceRepository";
import { JiraRepository } from "../infrastructure/database/jiraRepository";
import { WorkspaceRepository } from "../infrastructure/database/workspaceRepository";
import { UrlGroupRepository } from "../infrastructure/database/urlGroupRepository";
import { DeveloperApplicationRepository } from "../infrastructure/database/developerApplicationRepository";
import {
  NodeGitRunner,
  isTrustedProject,
} from "../infrastructure/git/nodeGitRunner";
import { FetchJiraClientFactory } from "../infrastructure/jira/fetchJiraClient";
import { FetchConfluenceClientFactory } from "../infrastructure/confluence/fetchConfluenceClient";
import {
  createVscodeHttpsFetch,
  VscodeHttpTransport,
} from "../infrastructure/http/vscodeHttpTransport";
import { createExtensionProxyFetch } from "../infrastructure/http/extensionProxy";
import { VscodeExtensionProxy } from "../infrastructure/vscode/vscodeExtensionProxy";
import {
  VscodeCommandExecutor,
  VscodeConfirmationGateway,
} from "../infrastructure/vscode/vscodeCommandExecutor";
import { VscodeProjectWorkspaceGateway } from "../infrastructure/vscode/vscodeProjectWorkspaceGateway";
import { createPlatformService } from "../platform/platformService";
import { NodeDeveloperApplicationProcessGateway } from "../platform/developerApplicationProcess";
import { DeveloperApplicationIconProvider } from "../platform/developerApplicationIcon";
import { createWebviewHtml } from "../webview/app/shell";
import type {
  ExtensionResponse,
  ShellPage,
} from "../webview/protocol/messages";
import { parseWebviewRequest } from "../webview/protocol/validation";

const OPEN_COMMAND = "devdashboardv1.open";
const SEARCH_COMMAND = "devdashboardv1.search";
const GUIDE_COMMAND = "devdashboardv1.guide";
const SNAPSHOT_COMMAND = "devdashboardv1.database.snapshot";
const RESTORE_COMMAND = "devdashboardv1.database.restore";
const LEGACY_OPEN_COMMAND = "devworkspace.open";
const LEGACY_SEARCH_COMMAND = "devworkspace.search";

export async function activate(
  context: vscode.ExtensionContext,
): Promise<void> {
  const version = (
    context.extension.packageJSON as { readonly version: string }
  ).version;
  let walkthroughShown = false;
  const databasePath = await prepareDatabasePath(
    context.globalStorageUri.fsPath,
  );
  const selectRestore = async (): Promise<string | undefined> => {
    const snapshots = await LocalDatabase.listSnapshots(databasePath);
    if (!snapshots.length) {
      await vscode.window.showWarningMessage(
        "No local database snapshots are available.",
      );
      return undefined;
    }
    const selected = await vscode.window.showQuickPick(
      snapshots.map((snapshot) => ({
        label: new Date(snapshot.createdAt).toLocaleString(),
        description: snapshot.kind,
        name: snapshot.name,
      })),
      {
        title: "Restore a local database snapshot",
        placeHolder: "Most recent snapshots first",
      },
    );
    if (!selected) return undefined;
    const confirmed = await vscode.window.showWarningMessage(
      "Restore this snapshot and reload VS Code? Close other VS Code windows using Work Deck first. Current local data will be replaced after validation; a pre-restore copy will be saved. Credentials and VS Code settings are not restored.",
      { modal: true },
      "Restore and reload",
    );
    return confirmed === "Restore and reload" ? selected.name : undefined;
  };
  let database: LocalDatabase;
  try {
    database = await LocalDatabase.open(databasePath);
  } catch (error) {
    const action = await vscode.window.showErrorMessage(
      "Work Deck could not open its database. The existing file has not been replaced. You can select a validated local snapshot to recover your data.",
      "Restore snapshot",
    );
    if (!action) throw error;
    const selected = await selectRestore();
    if (!selected) throw error;
    try {
      await LocalDatabase.restoreFile(databasePath, selected);
      await vscode.commands.executeCommand("workbench.action.reloadWindow");
      return;
    } catch {
      await vscode.window.showErrorMessage(
        "Snapshot recovery failed. The current database is retained if validation failed. Check file permissions, available disk space and snapshot compatibility.",
      );
      throw error;
    }
  }
  const noteRepository = new NoteRepository(database);
  const noteService = new NoteService(noteRepository);
  const calendarRepository = new CalendarRepository(database);
  const platform = createPlatformService();
  const projectWorkspace = new VscodeProjectWorkspaceGateway(
    context.globalState,
    platform.operatingSystem,
  );
  const userEnvironment = new UserEnvironment(platform.operatingSystem);
  let environmentEditPending = false;
  const workspaceRepository = new WorkspaceRepository(database);
  const workspaceService = new WorkspaceService(
    workspaceRepository,
    platform.operatingSystem,
  );
  const urlGroupRepository = new UrlGroupRepository(database);
  const urlGroupService = new UrlGroupService(urlGroupRepository);
  const developerApplicationService = new DeveloperApplicationService(
    new DeveloperApplicationRepository(database),
    new NodeDeveloperApplicationProcessGateway(platform.operatingSystem),
  );
  const developerApplicationIcons = new DeveloperApplicationIconProvider(
    platform.operatingSystem,
  );
  const homeService = new HomeService(
    noteRepository,
    urlGroupRepository,
    developerApplicationService,
  );
  const jiraRepository = new JiraRepository(database);
  const confluenceRepository = new ConfluenceRepository(database);
  const extensionProxy = new VscodeExtensionProxy(context.secrets);
  const networkOutput = vscode.window.createOutputChannel("Work Deck Network");
  context.subscriptions.push(networkOutput);
  networkOutput.appendLine(
    "Network diagnostics: retry Jira connection/sync, Confluence connection/refresh or GitHub connection/refresh. URLs, headers, credentials, content and raw errors are never logged.",
  );
  const httpTransport = new VscodeHttpTransport(
    createExtensionProxyFetch(
      async () => {
        const config = await extensionProxy.load();
        if (!config) {
          const http = vscode.workspace.getConfiguration("http");
          networkOutput.appendLine(
            `${new Date().toISOString()} VS Code networking: extension proxy support enabled=${http.get("proxySupport", "off") !== "off"}; additional fetch support enabled=${http.get("fetchAdditionalSupport", true) === true}; system certificates enabled=${http.get("systemCertificates", true) === true}. Proxy addresses and authentication data omitted.`,
          );
        }
        return config;
      },
      createVscodeHttpsFetch(),
      (message) =>
        networkOutput.appendLine(`${new Date().toISOString()} ${message}`),
    ),
  );
  const githubService = new GitHubService(context.secrets, httpTransport);
  const githubClone = new VscodeGitHubClone(context.secrets);
  // ponytail: one GitHub operation per host; split locks only if concurrent clones are needed.
  let githubOperationPending = false;
  const jiraService = new JiraService(
    jiraRepository,
    context.secrets,
    new FetchJiraClientFactory(httpTransport),
  );
  const confluenceService = new ConfluenceService(
    confluenceRepository,
    context.secrets,
    new FetchConfluenceClientFactory(httpTransport),
  );
  const jsonCalendars = new JsonCalendarService(
    context.globalState,
    async (uri) => {
      const file = vscode.Uri.parse(uri);
      if (file.scheme !== "file") throw new Error("Choose a local JSON file.");
      const details = await vscode.workspace.fs.stat(file);
      if (
        details.size > maxJsonCalendarBytes ||
        !(details.type & vscode.FileType.File)
      )
        throw new Error("Choose a JSON file up to 20 MB.");
      return vscode.workspace.fs.readFile(file);
    },
    (startDate, endDate) =>
      calendarRepository.listOverlapping(startDate, endDate),
    new HolidayExclusions(context.globalStorageUri.fsPath),
  );
  const calendarService = new CalendarService(
    calendarRepository,
    (year) => jsonCalendars.entries(year),
    () => jsonCalendars.sources(),
  );
  let showExistingDashboard:
    ((page?: ShellPage, replayGuide?: boolean) => Promise<void>) | undefined;
  const searchService = new SearchService([
    new LocalSearchProvider(noteRepository, workspaceRepository),
    new JiraCacheSearchProvider(jiraRepository),
    new ConfluenceCacheSearchProvider(confluenceRepository),
  ]);
  const commandExecutionService = new CommandExecutionService(
    workspaceRepository,
    new VscodeCommandExecutor(),
    new VscodeConfirmationGateway(),
    platform.operatingSystem,
  );
  const gitBranchService = new GitBranchService(new NodeGitRunner());
  context.subscriptions.push({
    dispose: () => {
      developerApplicationService.dispose();
      database.close();
    },
  });

  const showDevDashboardV1 = (
    initialPage?: ShellPage,
    replayGuide = false,
  ): void | Promise<void> => {
    if (showExistingDashboard)
      return showExistingDashboard(initialPage, replayGuide);

    let replayPending = replayGuide;
    let activePage: ShellPage = initialPage ?? "home";
    let webviewReady = false;
    let dashboardFocusMode = false;
    let focusPreferences:
      | {
          readonly showTabs?: string;
          readonly centerLayout?: boolean;
          readonly fullScreen?: boolean;
          readonly titleBar?: string;
        }
      | undefined;
    let confluenceSearchSequence = 0;
    const confluenceLinks = {
      preview: { request: 0, links: new Map<string, string>() },
      reader: { request: 0, links: new Map<string, string>() },
    };
    const clearConfluenceLinks = () => {
      for (const view of Object.values(confluenceLinks)) {
        view.request++;
        view.links.clear();
      }
    };
    const configureProxy = async () => {
      if (!(await extensionProxy.configure())) return;
      confluenceSearchSequence++;
      clearConfluenceLinks();
      confluenceService.clearReaderCache();
      await panel.webview.postMessage({
        type: "confluence.reloadDocuments",
      } satisfies ExtensionResponse);
    };
    let noteQuery = "";
    let searchQuery = "";
    let selectedCommandPath: string | undefined;
    const selectedProjectPaths = new SelectedPathAuthorizer();
    const panel = vscode.window.createWebviewPanel(
      "devdashboardv1.main",
      "Work Deck",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        localResourceRoots: [
          vscode.Uri.joinPath(context.extensionUri, "assets"),
        ],
        retainContextWhenHidden: false,
      },
    );

    const restoreFocusPreferences = async (): Promise<void> => {
      if (!focusPreferences) return;
      const previous = focusPreferences;
      focusPreferences = undefined;
      await Promise.all([
        vscode.workspace
          .getConfiguration("zenMode")
          .update(
            "showTabs",
            previous.showTabs,
            vscode.ConfigurationTarget.Global,
          ),
        vscode.workspace
          .getConfiguration("zenMode")
          .update(
            "centerLayout",
            previous.centerLayout,
            vscode.ConfigurationTarget.Global,
          ),
        vscode.workspace
          .getConfiguration("zenMode")
          .update(
            "fullScreen",
            previous.fullScreen,
            vscode.ConfigurationTarget.Global,
          ),
        vscode.workspace
          .getConfiguration("window")
          .update(
            "customTitleBarVisibility",
            previous.titleBar,
            vscode.ConfigurationTarget.Global,
          ),
      ]);
    };
    const toggleDashboardFocusMode = async (): Promise<void> => {
      const entering = !dashboardFocusMode;
      const zen = vscode.workspace.getConfiguration("zenMode");
      if (entering) {
        const windowConfiguration = vscode.workspace.getConfiguration("window");
        focusPreferences = {
          showTabs: zen.inspect<string>("showTabs")?.globalValue,
          centerLayout: zen.inspect<boolean>("centerLayout")?.globalValue,
          fullScreen: zen.inspect<boolean>("fullScreen")?.globalValue,
          titleBar: windowConfiguration.inspect<string>(
            "customTitleBarVisibility",
          )?.globalValue,
        };
        try {
          await Promise.all([
            zen.update("showTabs", "none", vscode.ConfigurationTarget.Global),
            zen.update(
              "centerLayout",
              false,
              vscode.ConfigurationTarget.Global,
            ),
            zen.update("fullScreen", true, vscode.ConfigurationTarget.Global),
            windowConfiguration.update(
              "customTitleBarVisibility",
              "never",
              vscode.ConfigurationTarget.Global,
            ),
          ]);
        } catch (error) {
          await restoreFocusPreferences();
          throw error;
        }
      }
      try {
        await vscode.commands.executeCommand("workbench.action.toggleZenMode");
        dashboardFocusMode = entering;
      } catch (error) {
        if (entering) await restoreFocusPreferences();
        throw error;
      } finally {
        if (!entering) await restoreFocusPreferences();
      }
    };

    const logoUri = panel.webview.asWebviewUri(
      vscode.Uri.joinPath(
        context.extensionUri,
        "assets",
        "devdashboardv1-icon.png",
      ),
    );
    panel.webview.html = createWebviewHtml(
      panel.webview.cspSource,
      logoUri.toString(),
    );

    const sendState = (): Thenable<boolean> =>
      panel.webview.postMessage({
        type: "shell.state",
        page: activePage,
        platform: platform.operatingSystem,
      } satisfies ExtensionResponse);

    const sendNotes = (query = ""): Thenable<boolean> => {
      noteQuery = query;
      const state = noteService.getState(query);
      return panel.webview.postMessage({
        type: "notes.state",
        query,
        ...state,
      } satisfies ExtensionResponse);
    };
    let workspaceRevision = 0;
    const sendWorkspace = async (
      force: boolean | string = false,
    ): Promise<boolean> => {
      const revision = ++workspaceRevision;
      const state = workspaceService.getState();
      const projects = await Promise.all(
        state.projects.map(async (project) => ({
          ...project,
          gitBranch: await gitBranchService.getBranch(project.localPath),
        })),
      );
      if (revision !== workspaceRevision || panelDisposed) return false;
      const checkUpstream =
        activePage === "workspace" && vscode.workspace.isTrusted;
      const sent = await panel.webview.postMessage({
        type: "workspace.state",
        ...state,
        projects,
        revision,
        checkUpstream,
      } satisfies ExtensionResponse);
      if (sent && checkUpstream) {
        const queue = projects.filter((project) => !!project.gitBranch);
        const worker = async () => {
          while (
            revision === workspaceRevision &&
            activePage === "workspace" &&
            !panelDisposed
          ) {
            const project = queue.shift();
            if (!project?.gitBranch) return;
            const trusted =
              vscode.workspace.isTrusted &&
              (await isTrustedProject(
                project.localPath,
                (vscode.workspace.workspaceFolders ?? [])
                  .filter((folder) => folder.uri.scheme === "file")
                  .map((folder) => folder.uri.fsPath),
              ));
            const status = trusted
              ? await gitBranchService.upstream(
                  project.localPath,
                  project.gitBranch,
                  force === true || force === project.id,
                )
              : "restricted";
            if (revision !== workspaceRevision || panelDisposed) return;
            await panel.webview.postMessage({
              type: "workspace.upstream",
              revision,
              id: project.id,
              status,
            } satisfies ExtensionResponse);
          }
        };
        // Publish each result independently without delaying IDE launch or other cards.
        void Promise.allSettled(
          Array.from({ length: Math.min(3, queue.length) }, worker),
        );
      }
      return sent;
    };
    const sendIdeState = (): Thenable<boolean> =>
      panel.webview.postMessage({
        type: "ide.state",
        ides: projectWorkspace.ides(),
      } satisfies ExtensionResponse);
    let nextMeetingTimer: ReturnType<typeof setTimeout> | undefined;
    let panelDisposed = false;
    const calendarCards = (previousDay?: string) => {
      const now = new Date();
      const entries = calendarService.getState(now.getFullYear()).entries;
      const { today, refreshAt, meetings } = homeMeetings(entries, now);
      clearTimeout(nextMeetingTimer);
      nextMeetingTimer = setTimeout(
        () => {
          if (webviewReady && !panelDisposed)
            void sendCalendarCards(today).catch(() =>
              vscode.window.showWarningMessage(
                "Work Deck could not refresh today's meetings.",
              ),
            );
        },
        Math.max(1, refreshAt - Date.now()),
      );
      const cards = {
        meetings: meetings.map((entry) => ({
          ...entry,
          canJoin: !!jsonCalendars.meetingLink(entry.id),
        })),
      };
      if (previousDay === today) return cards;
      const todayEntries = entries.filter(
        (entry) => entry.startDate <= today && entry.endDate >= today,
      );
      const conflicts = findMeetingConflicts(todayEntries, today);
      const todaySchedule = todayEntries
        .sort((a, b) => a.startTime.localeCompare(b.startTime))
        .slice(0, 50)
        .map((entry) => ({
          ...entry,
          conflict: conflicts.has(entry.id),
          duration: meetingDuration(entry),
        }));
      return { ...cards, todaySchedule };
    };
    const sendCalendarCards = async (previousDay?: string): Promise<void> => {
      if (panelDisposed) return;
      await panel.webview.postMessage({
        type: "home.meetings",
        state: calendarCards(previousDay),
      } satisfies ExtensionResponse);
    };
    const sendHome = async (refreshRecent = false): Promise<boolean> => {
      const recent = await jiraService.getRecentIssues(refreshRecent);
      const state = homeService.getState();
      return panel.webview.postMessage({
        type: "home.state",
        state: {
          ...state,
          recentJiraIssues: recent.issues,
          recentJiraSprints: recent.sprints,
          recentJiraMessage: recent.message,
          developerApplications: await Promise.all(
            state.developerApplications.map(async (application) => ({
              ...application,
              iconDataUrl: await developerApplicationIcons.getIcon(
                developerApplicationService.getIconSource(application.id),
              ),
            })),
          ),
          ...(panelDisposed ? {} : calendarCards()),
        },
      } satisfies ExtensionResponse);
    };
    let calendarRefreshPending = false;
    const refreshConfiguredCalendars = async (): Promise<void> => {
      if (calendarRefreshPending) return;
      calendarRefreshPending = true;
      try {
        await jsonCalendars.loadSaved();
        await panel.webview.postMessage({
          type: "calendar.sources",
          sources: jsonCalendars.sources(),
        } satisfies ExtensionResponse);
        if (activePage === "calendar") {
          await panel.webview.postMessage({
            type: "calendar.invalidated",
          } satisfies ExtensionResponse);
        }
        await sendCalendarCards();
      } finally {
        calendarRefreshPending = false;
      }
    };
    const calendarRefreshTimer = setInterval(
      () => void refreshConfiguredCalendars(),
      5 * 60_000,
    );
    const appChangeSubscription = developerApplicationService.onDidChange(
      () => {
        void sendHome();
      },
    );
    const sendJira = async (): Promise<boolean> =>
      panel.webview.postMessage({
        type: "jira.state",
        state: await jiraService.refresh(),
      } satisfies ExtensionResponse);
    const sendLocalJira = () =>
      panel.webview.postMessage({
        type: "jira.local.state",
        state: jiraService.boardState(),
      } satisfies ExtensionResponse);
    const sendConfluence = async (): Promise<boolean> =>
      panel.webview.postMessage({
        type: "confluence.state",
        state: await confluenceService.refresh(),
      } satisfies ExtensionResponse);
    const sendSearch = (query = ""): Thenable<boolean> => {
      searchQuery = query;
      return panel.webview.postMessage({
        type: "search.state",
        state: searchService.search(query),
      } satisfies ExtensionResponse);
    };

    const sendWalkthrough = async (): Promise<void> => {
      const mode = replayPending
        ? "tour"
        : walkthroughShown
          ? undefined
          : walkthroughMode(
              context.globalState.get<string>(walkthroughVersionKey),
              version,
            );
      replayPending = false;
      if (mode) {
        walkthroughShown = true;
        await context.globalState.update(walkthroughVersionKey, version);
        await panel.webview.postMessage({
          type: "walkthrough.state",
          mode,
          version,
        } satisfies ExtensionResponse);
      }
    };

    showExistingDashboard = async (page, replay = false) => {
      if (page) activePage = page;
      replayPending ||= replay;
      const alreadyVisible = panel.visible;
      panel.reveal(panel.viewColumn, false);
      // Hidden webviews reload and process the requested action on shell.ready.
      if (!alreadyVisible || !webviewReady) return;
      if (page) await sendState();
      if (page === "workspace") await sendWorkspace();
      if (page === "search" && activePage === "search") await sendSearch();
      if (replay && replayPending) await sendWalkthrough();
    };

    const pendingCommentConfirmations = new Set<string>();
    const pendingJiraActions = new Set<string>();
    const messageSubscription = panel.webview.onDidReceiveMessage(
      async (message: unknown) => {
        const parsed = parseWebviewRequest(message);
        if (!parsed.ok) {
          await panel.webview.postMessage({
            type: "protocol.error",
            correlation: parsed.correlation,
            code: "invalid_message",
            message: "Work Deck rejected an invalid Webview message.",
          } satisfies ExtensionResponse);
          return;
        }
        const request = parsed.value;
        try {
          switch (request.type) {
            case "calendar.refresh":
            case "calendar.save":
            case "calendar.delete":
            case "calendar.type.save":
            case "calendar.type.delete":
              try {
                if (request.type === "calendar.save")
                  await calendarService.save(request.entry);
                if (request.type === "calendar.type.save")
                  await calendarService.saveType(request.leaveType);
                if (
                  request.type === "calendar.delete" ||
                  request.type === "calendar.type.delete"
                ) {
                  const choice = await vscode.window.showWarningMessage(
                    "Delete this local calendar item?",
                    { modal: true },
                    "Delete",
                  );
                  if (choice !== "Delete") {
                    await panel.webview.postMessage({
                      type: "calendar.error",
                      correlation: parsed.correlation,
                      message: "Deletion cancelled.",
                    } satisfies ExtensionResponse);
                    return;
                  }
                  if (request.type === "calendar.delete")
                    await calendarService.delete(request.id);
                  else await calendarService.deleteType(request.id);
                }
                await panel.webview.postMessage({
                  type:
                    request.type === "calendar.refresh"
                      ? "calendar.state"
                      : "calendar.saved",
                  correlation: parsed.correlation,
                  state: calendarService.getPlannerState(request.year),
                } satisfies ExtensionResponse);
              } catch (error) {
                await panel.webview.postMessage({
                  type: "calendar.error",
                  correlation: parsed.correlation,
                  message:
                    error instanceof Error
                      ? error.message
                      : "Calendar operation failed. Your draft is retained.",
                } satisfies ExtensionResponse);
              }
              return;
            case "calendar.json.add":
            case "calendar.json.refresh":
            case "calendar.json.remove": {
              try {
                if (request.type === "calendar.json.add") {
                  const picked = await vscode.window.showOpenDialog({
                    canSelectFiles: true,
                    canSelectFolders: false,
                    canSelectMany: false,
                    filters: { JSON: ["json"] },
                    title: "Choose a local calendar JSON file",
                  });
                  if (!picked?.[0]) return;
                  await jsonCalendars.add(
                    picked[0].toString(),
                    basename(picked[0].fsPath),
                    request.color,
                    request.holidays,
                  );
                } else if (request.type === "calendar.json.refresh") {
                  await jsonCalendars.refresh(request.id);
                } else {
                  const choice = await vscode.window.showWarningMessage(
                    "Remove this JSON calendar source? The source file will not be changed.",
                    { modal: true },
                    "Remove",
                  );
                  if (choice !== "Remove") return;
                  await jsonCalendars.remove(request.id);
                }
                await panel.webview.postMessage({
                  type: "calendar.sources",
                  sources: jsonCalendars.sources(),
                  message: "JSON calendar updated.",
                } satisfies ExtensionResponse);
                await panel.webview.postMessage({
                  type: "calendar.saved",
                  correlation: parsed.correlation,
                  state: calendarService.getPlannerState(request.year),
                } satisfies ExtensionResponse);
                await sendHome();
              } catch (error) {
                const message =
                  error instanceof Error
                    ? error.message
                    : "JSON calendar could not be loaded.";
                await panel.webview.postMessage({
                  type: "calendar.sources",
                  sources: jsonCalendars.sources(),
                  message,
                  error: true,
                } satisfies ExtensionResponse);
                await panel.webview.postMessage({
                  type: "calendar.error",
                  correlation: parsed.correlation,
                  message,
                } satisfies ExtensionResponse);
              }
              return;
            }
            case "calendar.json.event": {
              const entry = jsonCalendars.event(request.id);
              if (!entry) {
                await panel.webview.postMessage({
                  type: "calendar.error",
                  correlation: parsed.correlation,
                  message: "Refresh this JSON calendar to view the event.",
                } satisfies ExtensionResponse);
                return;
              }
              const link = jsonCalendars.link(entry.id);
              const choice = await vscode.window.showInformationMessage(
                entry.title,
                {
                  modal: true,
                  detail: `Source: ${entry.sourceName}${entry.kind === "holiday" ? "" : " · Read-only"}\n${entry.startDate}${entry.startTime ? " " + entry.startTime + " – " + entry.endDate + " " + entry.endTime : (entry.endDate === entry.startDate ? "" : " – " + entry.endDate) + " · All day"}\n\n${entry.kind === "holiday" ? "Remove this holiday from Work Deck only. The JSON file will stay unchanged and refreshing will keep it removed.\n\n" : ""}${entry.agenda}`,
                },
                ...(entry.kind === "holiday"
                  ? ["Remove holiday"]
                  : link
                    ? ["Open meeting link"]
                    : []),
              );
              if (choice === "Remove holiday" && entry.kind === "holiday") {
                try {
                  await jsonCalendars.removeHoliday(entry.id);
                } catch {
                  await vscode.window.showErrorMessage(
                    "Could not remove this holiday. Refresh the calendar and try again.",
                  );
                  return;
                }
                await panel.webview.postMessage({
                  type: "calendar.saved",
                  correlation: parsed.correlation,
                  state: calendarService.getPlannerState(request.year),
                } satisfies ExtensionResponse);
                await sendCalendarCards();
                return;
              }
              if (choice === "Open meeting link" && link) {
                if (jsonCalendars.link(entry.id) === link)
                  await vscode.env.openExternal(vscode.Uri.parse(link));
                else
                  await vscode.window.showWarningMessage(
                    "This event changed. Open it again from the calendar.",
                  );
              }
              return;
            }
            case "calendar.json.open": {
              const link = jsonCalendars.meetingLink(request.id);
              if (!link) {
                await vscode.window.showWarningMessage(
                  "A supported Teams or Zoom join link is unavailable. Refresh the JSON calendar.",
                );
                return;
              }
              await vscode.env.openExternal(vscode.Uri.parse(link));
              return;
            }
            case "github.status":
              await panel.webview.postMessage({
                type: "github.state",
                state: await githubService.state(),
              } satisfies ExtensionResponse);
              return;
            case "github.configure":
            case "github.disconnect":
            case "github.refresh":
            case "github.discoverMore":
            case "github.repositories":
            case "github.clone": {
              if (githubOperationPending) {
                await panel.webview.postMessage({
                  type: "github.state",
                  state: await githubService.state(
                    "A GitHub operation is already running.",
                  ),
                } satisfies ExtensionResponse);
                return;
              }
              githubOperationPending = true;
              try {
                if (request.type === "github.configure") {
                  const token = await vscode.window.showInputBox({
                    title: "Connect GitHub.com",
                    prompt:
                      "GitHub PAT: grant read access to repository metadata and contents for private clones. Organization access may require SSO/admin approval. The PAT is stored only in VS Code SecretStorage.",
                    password: true,
                    ignoreFocusOut: true,
                    validateInput: (value) =>
                      !value.trim() || value.length > 1024 || /\s/u.test(value)
                        ? "Enter a PAT without whitespace."
                        : undefined,
                  });
                  if (token) {
                    await githubService.connect(token);
                    await githubService.refresh();
                  }
                } else if (request.type === "github.disconnect") {
                  if (
                    (await vscode.window.showWarningMessage(
                      "Disconnect GitHub and remove its saved PAT? Local clones and projects will remain.",
                      { modal: true },
                      "Disconnect",
                    )) === "Disconnect"
                  )
                    await githubService.disconnect();
                } else if (request.type === "github.refresh") {
                  await githubService.refresh();
                } else if (request.type === "github.discoverMore") {
                  await githubService.discoverMore();
                } else if (request.type === "github.repositories") {
                  await panel.webview.postMessage({
                    type: "github.state",
                    state: await githubService.browse(
                      request.owner,
                      request.more,
                    ),
                  } satisfies ExtensionResponse);
                  return;
                } else {
                  if (request.type !== "github.clone") return;
                  const repo = await githubService.repository(request.id);
                  const localPath = await githubClone.clone(repo);
                  if (localPath) {
                    if (
                      !workspaceRepository
                        .getState()
                        .projects.some(
                          (project) => project.localPath === localPath,
                        )
                    )
                      await workspaceService.createProject(
                        repo.name,
                        localPath,
                      );
                    await sendWorkspace();
                    await vscode.window.showInformationMessage(
                      "Cloned repository added to Project launcher.",
                    );
                  }
                }
                await panel.webview.postMessage({
                  type: "github.state",
                  state: await githubService.state(),
                } satisfies ExtensionResponse);
              } catch (error) {
                const message =
                  error instanceof GitHubError
                    ? error.message
                    : "GitHub operation could not finish. Check VS Code Git and network settings. No automatic retry was attempted.";
                let state: GitHubState;
                try {
                  state = await githubService.state(message);
                } catch {
                  state = {
                    connected: false,
                    login: "",
                    organizations: [],
                    owner: "",
                    repositories: [],
                    hasMore: false,
                    hasMoreOrganizations: false,
                    message,
                  };
                }
                await panel.webview.postMessage({
                  type: "github.state",
                  state,
                } satisfies ExtensionResponse);
                await vscode.window.showErrorMessage(message);
              } finally {
                githubOperationPending = false;
              }
              return;
            }
            case "network.configure":
              await configureProxy();
              return;
            case "walkthrough.open":
              await panel.webview.postMessage({
                type: "walkthrough.state",
                mode: "tour",
                version,
              } satisfies ExtensionResponse);
              return;
            case "shell.fullscreen":
              await toggleDashboardFocusMode();
              return;
            case "shell.ready":
              await database.refresh();
              await jsonCalendars.loadSaved();
              webviewReady = true;
              await sendState();
              await sendIdeState();
              await panel.webview.postMessage({
                type: "calendar.sources",
                sources: jsonCalendars.sources(),
              } satisfies ExtensionResponse);
              await sendWalkthrough();
              await sendNotes();
              await sendWorkspace();
              void sendHome(true);
              await sendJira();
              await sendConfluence();
              if (activePage === "search") await sendSearch();
              return;
            case "home.refresh":
              await sendHome(true);
              return;
            case "home.search":
              activePage = "notes";
              await sendState();
              await sendNotes(request.query);
              return;
            case "urls.create":
              await urlGroupService.create(request.name, request.urls);
              await panel.webview.postMessage({
                type: "urls.saved",
              } satisfies ExtensionResponse);
              await sendHome();
              return;
            case "urls.update":
              await urlGroupService.update(
                request.id,
                request.name,
                request.urls,
              );
              await panel.webview.postMessage({
                type: "urls.saved",
              } satisfies ExtensionResponse);
              await sendHome();
              return;
            case "urls.delete":
              await urlGroupService.delete(request.id);
              await sendHome();
              return;
            case "urls.open":
              await vscode.env.openExternal(
                vscode.Uri.parse(
                  urlGroupService.getUrl(request.id, request.index),
                ),
              );
              return;
            case "urls.openAll":
              for (const url of urlGroupService.getUrls(request.id))
                await vscode.env.openExternal(vscode.Uri.parse(url));
              return;
            case "apps.browse": {
              const selected = await vscode.window.showOpenDialog({
                canSelectFiles: true,
                canSelectFolders: platform.operatingSystem === "macos",
                canSelectMany: false,
                openLabel: "Add developer application",
                title: "Select an application executable",
              });
              const application = selected?.[0];
              if (!application) return;
              await developerApplicationService.add(application.fsPath);
              await sendHome();
              return;
            }
            case "apps.launch":
              await developerApplicationService.launch(request.id);
              await sendHome();
              return;
            case "apps.close": {
              const confirmed = await vscode.window.showWarningMessage(
                "Close this application? Unsaved work in the application may be lost.",
                { modal: true },
                "Close application",
              );
              if (confirmed !== "Close application") return;
              await developerApplicationService.close(request.id);
              await sendHome();
              return;
            }
            case "apps.delete":
              await developerApplicationService.delete(request.id);
              await sendHome();
              return;
            case "search.query":
              await sendSearch(request.query);
              return;
            case "search.open":
              if (request.resultType === "note") {
                activePage = "notes";
                await sendState();
                await sendNotes();
                await panel.webview.postMessage({
                  type: "search.note",
                  id: request.id,
                } satisfies ExtensionResponse);
              } else if (request.resultType === "project") {
                const project = workspaceRepository.getProject(request.id);
                if (!project) throw new Error("Project was not found.");
                await projectWorkspace.openProject(project.localPath);
              } else if (request.resultType === "command") {
                await commandExecutionService.execute(request.id);
              } else if (request.resultType === "jira_issue") {
                await vscode.env.openExternal(
                  vscode.Uri.parse(jiraService.getIssueUrl(request.id)),
                );
              } else {
                await vscode.env.openExternal(
                  vscode.Uri.parse(confluenceService.getPageUrl(request.id)),
                );
              }
              return;
            case "github.tokenHelp":
              await vscode.env.openExternal(
                vscode.Uri.parse(
                  "https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens",
                ),
              );
              return;
            case "confluence.connect": {
              const cloud = isAtlassianCloud(request.baseUrl);
              const email = cloud
                ? await vscode.window.showInputBox({
                    title: "Connect Confluence Cloud",
                    prompt: "Enter your Atlassian account email",
                    ignoreFocusOut: true,
                    validateInput: (value) =>
                      /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value.trim())
                        ? undefined
                        : "Enter a valid email address.",
                  })
                : undefined;
              if (cloud && email === undefined) return;
              const token = await vscode.window.showInputBox({
                title: "Connect Confluence",
                prompt: cloud
                  ? "Enter your Atlassian API token"
                  : "Enter a Confluence personal access token",
                password: true,
                ignoreFocusOut: true,
              });
              if (token === undefined) return;
              clearConfluenceLinks();
              await panel.webview.postMessage({
                type: "confluence.state",
                state: await confluenceService.connect(
                  "Confluence",
                  request.baseUrl,
                  token,
                  email,
                ),
              } satisfies ExtensionResponse);
              return;
            }
            case "confluence.refresh":
              confluenceSearchSequence++;
              clearConfluenceLinks();
              confluenceService.clearReaderCache();
              await sendConfluence();
              return;
            case "confluence.disconnect":
              confluenceSearchSequence++;
              clearConfluenceLinks();
              await confluenceService.disconnect();
              await sendConfluence();
              return;
            case "confluence.search": {
              const sequence = ++confluenceSearchSequence;
              try {
                const state = await confluenceService.search(request.query);
                if (sequence !== confluenceSearchSequence) return;
                await panel.webview.postMessage({
                  type: "confluence.state",
                  state,
                } satisfies ExtensionResponse);
              } catch (error) {
                if (sequence !== confluenceSearchSequence) return;
                throw error;
              }
              return;
            }
            case "confluence.link.open": {
              const url =
                confluenceLinks.reader.links.get(request.linkId) ??
                confluenceLinks.preview.links.get(request.linkId);
              if (!url) {
                void vscode.window.showWarningMessage(
                  "This Confluence link is no longer available. Reopen the page and try again.",
                );
                return;
              }
              if (!(await vscode.env.openExternal(vscode.Uri.parse(url))))
                void vscode.window.showWarningMessage(
                  "Confluence could not open the default browser.",
                );
              return;
            }
            case "confluence.open":
              try {
                const opened = await vscode.env.openExternal(
                  vscode.Uri.parse(
                    confluenceService.getPageUrl(
                      request.id,
                      request.noteId
                        ? noteRepository.get(request.noteId)
                        : undefined,
                    ),
                  ),
                );
                if (!opened)
                  await vscode.window.showWarningMessage(
                    "Confluence could not open the default browser. Check your browser configuration.",
                  );
              } catch (error) {
                await vscode.window.showErrorMessage(
                  connectionErrorMessage("confluence", error),
                );
              }
              return;
            case "confluence.reader":
            case "confluence.preview": {
              const responseType = request.type;
              const target =
                responseType === "confluence.preview" ? "preview" : "reader";
              const view = confluenceLinks[target];
              const sequence = ++view.request;
              // Preview links can also be used when Focus Reader reuses that document.
              view.links.clear();
              const sendDocument = ({
                links,
                ...document
              }: Awaited<ReturnType<ConfluenceService["readPage"]>>) => {
                if (view.request !== sequence) return;
                view.links = new Map(Object.entries(links ?? {}));
                return panel.webview.postMessage({
                  type: responseType,
                  document,
                } satisfies ExtensionResponse);
              };
              try {
                await sendDocument(
                  await confluenceService.readPage(
                    request.id,
                    (document) => {
                      void sendDocument(document);
                    },
                    request.noteId
                      ? noteRepository.get(request.noteId)
                      : undefined,
                  ),
                );
              } catch (error) {
                if (view.request !== sequence) return;
                await panel.webview.postMessage({
                  type: "confluence.readError",
                  id: request.id,
                  target,
                  message: connectionErrorMessage("confluence", error),
                } satisfies ExtensionResponse);
              }
              return;
            }
            case "confluence.bookmark": {
              const page = confluenceService.getPage(request.id);
              const content = [
                "CONFLUENCE REFERENCE BOOKMARK",
                "",
                "This note is a local reference bookmark to a Confluence page.",
                "",
                `Document ID: ${page.id}`,
                ...(page.spaceName ? [`Space: ${page.spaceName}`] : []),
                `URL: ${page.webUrl}`,
              ].join("\n");
              const noteId = await noteService.createNote(page.title, content);
              activePage = "notes";
              await panel.webview.postMessage({
                type: "confluence.bookmarked",
                noteId,
              } satisfies ExtensionResponse);
              await sendState();
              await sendNotes();
              return;
            }
            case "jira.connect": {
              const cloud = isAtlassianCloud(request.baseUrl);
              const email = cloud
                ? await vscode.window.showInputBox({
                    title: "Connect Jira Cloud",
                    prompt: "Enter your Atlassian account email",
                    ignoreFocusOut: true,
                    validateInput: (value) =>
                      /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value.trim())
                        ? undefined
                        : "Enter a valid email address.",
                  })
                : undefined;
              if (cloud && email === undefined) return;
              const token = await vscode.window.showInputBox({
                title: "Connect Jira",
                prompt: cloud
                  ? "Enter your Atlassian API token"
                  : "Enter a Jira personal access token",
                password: true,
                ignoreFocusOut: true,
              });
              if (token === undefined) return;
              await panel.webview.postMessage({
                type: "jira.state",
                state: await jiraService.connect(
                  "Jira",
                  request.baseUrl,
                  token,
                  email,
                ),
              } satisfies ExtensionResponse);
              await sendHome(true);
              return;
            }
            case "jira.refresh":
              await sendJira();
              await sendHome(true);
              return;
            case "jira.more":
              await panel.webview.postMessage({
                type: "jira.state",
                state: await jiraService.refresh(true),
              } satisfies ExtensionResponse);
              return;
            case "jira.disconnect":
              await jiraService.disconnect();
              await sendJira();
              await sendHome();
              return;
            case "jira.issue":
              try {
                await panel.webview.postMessage({
                  type: "jira.issue",
                  issue: await jiraService.getIssue(request.issueKey),
                } satisfies ExtensionResponse);
              } catch {
                await panel.webview.postMessage({
                  type: "jira.viewer.error",
                  issueKey: request.issueKey,
                  target: "issue",
                  message:
                    "Could not load this issue. Check Jira connection and Browse Projects permissions.",
                } satisfies ExtensionResponse);
              }
              return;
            case "jira.actions":
              try {
                await panel.webview.postMessage({
                  type: "jira.actions",
                  issueKey: request.issueKey,
                  actions: await jiraService.getIssueActions(request.issueKey),
                } satisfies ExtensionResponse);
              } catch {
                await panel.webview.postMessage({
                  type: "jira.viewer.error",
                  issueKey: request.issueKey,
                  target: "actions",
                  message:
                    "Could not load assignees or workflow actions. Check Jira permissions.",
                } satisfies ExtensionResponse);
              }
              return;
            case "jira.assign":
            case "jira.transition": {
              if (pendingJiraActions.has(request.issueKey)) return;
              pendingJiraActions.add(request.issueKey);
              try {
                const actions = await jiraService.getIssueActions(
                  request.issueKey,
                );
                const assignee =
                  request.type === "jira.assign" && request.assigneeId !== null
                    ? actions.users.find(
                        (user) => user.id === request.assigneeId,
                      )
                    : undefined;
                const transition =
                  request.type === "jira.transition"
                    ? actions.transitions.find(
                        (item) => item.id === request.transitionId,
                      )
                    : undefined;
                if (
                  (request.type === "jira.assign" &&
                    request.assigneeId !== null &&
                    !assignee) ||
                  (request.type === "jira.transition" && !transition)
                )
                  throw new Error("Jira action is no longer available.");
                const label =
                  request.type === "jira.assign"
                    ? `Assign ${request.issueKey} to ${assignee?.displayName ?? "Unassigned"}?`
                    : `Move ${request.issueKey} to ${transition!.toStatus}?`;
                const action =
                  request.type === "jira.assign"
                    ? "Update assignee"
                    : "Change status";
                const confirmed = await vscode.window.showWarningMessage(
                  label,
                  { modal: true },
                  action,
                );
                if (confirmed !== action) {
                  await panel.webview.postMessage({
                    type: "jira.action.result",
                    issueKey: request.issueKey,
                    message: "Jira update cancelled.",
                  } satisfies ExtensionResponse);
                  return;
                }
                let issue;
                try {
                  issue =
                    request.type === "jira.assign"
                      ? await jiraService.assignIssue(
                          request.issueKey,
                          request.assigneeId,
                        )
                      : await jiraService.transitionIssue(
                          request.issueKey,
                          request.transitionId,
                        );
                } catch {
                  await panel.webview.postMessage({
                    type: "jira.action.result",
                    issueKey: request.issueKey,
                    message:
                      "Jira rejected the update. Check issue permissions and current workflow state before retrying.",
                  } satisfies ExtensionResponse);
                  return;
                }
                try {
                  await panel.webview.postMessage({
                    type: "jira.actions",
                    issueKey: request.issueKey,
                    actions: await jiraService.getIssueActions(
                      request.issueKey,
                    ),
                  } satisfies ExtensionResponse);
                  await sendJira();
                  await sendHome(true);
                } catch {
                  // The confirmed mutation succeeded; the reader refresh remains manual.
                }
                await panel.webview.postMessage({
                  type: "jira.action.result",
                  issueKey: request.issueKey,
                  issue,
                  message:
                    request.type === "jira.assign"
                      ? "Assignee updated."
                      : "Status updated.",
                } satisfies ExtensionResponse);
              } catch {
                await panel.webview.postMessage({
                  type: "jira.action.result",
                  issueKey: request.issueKey,
                  message:
                    "This Jira action is unavailable. Refresh the issue and check permissions.",
                } satisfies ExtensionResponse);
              } finally {
                pendingJiraActions.delete(request.issueKey);
              }
              return;
            }
            case "jira.comments":
              try {
                await panel.webview.postMessage({
                  type: "jira.comments",
                  issueKey: request.issueKey,
                  startAt: request.startAt,
                  page: await jiraService.getComments(
                    request.issueKey,
                    request.startAt,
                  ),
                } satisfies ExtensionResponse);
              } catch {
                await panel.webview.postMessage({
                  type: "jira.viewer.error",
                  issueKey: request.issueKey,
                  target: "comments",
                  message:
                    "Could not load comments. Check the connection and issue permissions.",
                } satisfies ExtensionResponse);
              }
              return;
            case "jira.comment.add": {
              if (pendingCommentConfirmations.has(request.issueKey)) return;
              pendingCommentConfirmations.add(request.issueKey);
              try {
                const confirmed = await vscode.window.showInformationMessage(
                  `Post a comment to ${request.issueKey}? It will be visible to people with access to this Jira issue.`,
                  { modal: true },
                  "Post comment",
                );
                if (confirmed !== "Post comment") {
                  await panel.webview.postMessage({
                    type: "jira.comment.result",
                    issueKey: request.issueKey,
                    message: "Posting cancelled.",
                  } satisfies ExtensionResponse);
                  return;
                }
                try {
                  await panel.webview.postMessage({
                    type: "jira.comment.result",
                    issueKey: request.issueKey,
                    comment: await jiraService.addComment(
                      request.issueKey,
                      request.body,
                    ),
                  } satisfies ExtensionResponse);
                } catch {
                  await panel.webview.postMessage({
                    type: "jira.comment.result",
                    issueKey: request.issueKey,
                    message:
                      "Could not confirm posting. Check the Jira thread before retrying, and verify Add Comments permissions.",
                  } satisfies ExtensionResponse);
                }
                return;
              } finally {
                pendingCommentConfirmations.delete(request.issueKey);
              }
            }
            case "jira.open":
              await vscode.env.openExternal(
                vscode.Uri.parse(jiraService.getIssueUrl(request.issueKey)),
              );
              return;
            case "jira.search":
              await panel.webview.postMessage({
                type: "jira.state",
                state: await jiraService.search(request.query),
              } satisfies ExtensionResponse);
              return;
            case "jira.filters":
              try {
                await panel.webview.postMessage({
                  type: "jira.filters",
                  filters: await jiraService.getSavedFilters(),
                } satisfies ExtensionResponse);
              } catch (error) {
                await panel.webview.postMessage({
                  type: "jira.filters",
                  filters: [],
                  message:
                    typeof error === "object" &&
                    error !== null &&
                    "status" in error &&
                    error.status === 401
                      ? "Jira credentials were rejected. Reconnect Jira in Settings."
                      : typeof error === "object" &&
                          error !== null &&
                          "status" in error &&
                          error.status === 403
                        ? "Jira denied access to saved filters. Check filter permissions."
                        : "Saved filters could not load. Check the Jira connection and network in Settings.",
                } satisfies ExtensionResponse);
              }
              return;
            case "jira.preset":
              await panel.webview.postMessage({
                type: "jira.state",
                state: await jiraService.search(
                  jiraQuickFilters[request.preset],
                ),
              } satisfies ExtensionResponse);
              return;
            case "jira.local.create":
              await jiraService.createLocalCard(
                request.summary,
                request.status,
              );
              await sendLocalJira();
              return;
            case "jira.local.move":
              await jiraService.moveLocalCard(request.id, request.status);
              await sendLocalJira();
              return;
            case "jira.local.delete":
              await jiraService.deleteLocalCard(request.id);
              await sendLocalJira();
              return;
            case "navigation.select":
              activePage = request.page;
              await sendState();
              if (activePage === "settings")
                await panel.webview.postMessage({
                  type: "calendar.sources",
                  sources: jsonCalendars.sources(),
                } satisfies ExtensionResponse);
              if (activePage === "settings") await sendIdeState();
              if (activePage === "notes") await sendNotes();
              if (activePage === "workspace") await sendWorkspace();
              if (activePage === "home") await sendHome(true);
              if (activePage === "jira" || activePage === "settings")
                await sendJira();
              if (activePage === "knowledge" || activePage === "settings")
                await sendConfluence();
              if (activePage === "search") await sendSearch();
              return;
            case "notes.refresh":
              await sendNotes(request.query);
              return;
            case "notes.create": {
              let id: string;
              try {
                id = await noteService.createNote(
                  request.title,
                  request.content,
                );
              } catch (error) {
                await panel.webview.postMessage({
                  type: "notes.createFailed",
                  requestId: request.requestId,
                } satisfies ExtensionResponse);
                if (error instanceof DatabaseWriteConflict)
                  await vscode.window.showErrorMessage(error.message);
                return;
              }
              await panel.webview.postMessage({
                type: "notes.created",
                requestId: request.requestId,
                id,
                updatedAt: noteRepository.get(id).updatedAt,
              } satisfies ExtensionResponse);
              break;
            }
            case "notes.update": {
              const saved = await noteService.updateNote(
                request.id,
                request.title,
                request.content,
                request.expected,
              );
              await panel.webview.postMessage({
                type: "notes.saved",
                originalId: request.id,
                ...saved,
              } satisfies ExtensionResponse);
              if (saved.id !== request.id)
                void vscode.window.showWarningMessage(
                  "Another window changed or deleted this note. Your edits were saved as a conflict copy in Notes.",
                );
              break;
            }
            case "notes.delete":
              await noteService.deleteNote(request.id, request.expected);
              break;
            case "sticky.create":
              await noteService.createStickyNote(
                request.content,
                request.color,
                request.sortOrder,
              );
              break;
            case "sticky.update": {
              const saved = await noteService.updateStickyNote(
                request.id,
                request.content,
                request.color,
                request.sortOrder,
                request.expected,
              );
              if (saved.id !== request.id)
                void vscode.window.showWarningMessage(
                  "Another window changed or deleted this sticky note. Your edits were saved as a separate sticky note.",
                );
              break;
            }
            case "sticky.delete":
              await noteService.deleteStickyNote(request.id, request.expected);
              break;
            case "workspace.refresh":
              await sendWorkspace(true);
              return;
            case "ide.configure":
              await projectWorkspace.configure();
              await sendIdeState();
              return;
            case "ide.remove":
              await projectWorkspace.remove(request.id);
              await sendIdeState();
              return;
            case "projects.browse": {
              const selected = await vscode.window.showOpenDialog({
                canSelectFiles: false,
                canSelectFolders: true,
                canSelectMany: false,
                openLabel: "Select project folder",
              });
              const folder = selected?.[0];
              if (folder) {
                selectedProjectPaths.authorize(folder.fsPath);
                await panel.webview.postMessage({
                  type: "projects.pathSelected",
                  localPath: folder.fsPath,
                  name: basename(folder.fsPath),
                } satisfies ExtensionResponse);
              }
              return;
            }
            case "commands.browse": {
              const selected = await vscode.window.showOpenDialog({
                canSelectFiles: false,
                canSelectFolders: true,
                canSelectMany: false,
                openLabel: "Select terminal folder",
              });
              const folder = selected?.[0];
              if (folder) {
                selectedCommandPath = folder.fsPath;
                await panel.webview.postMessage({
                  type: "commands.pathSelected",
                  localPath: folder.fsPath,
                } satisfies ExtensionResponse);
              }
              return;
            }
            case "projects.create":
              if (!selectedProjectPaths.consume(request.localPath))
                throw new Error("Project path was not selected by the user.");
              await workspaceService.createProject(
                request.name,
                request.localPath,
              );
              break;
            case "projects.update":
              if (
                workspaceRepository.getProject(request.id as string)
                  ?.localPath !== request.localPath &&
                !selectedProjectPaths.consume(request.localPath)
              )
                throw new Error("Project path was not selected by the user.");
              await workspaceService.updateProject(
                request.id as string,
                request.name,
                request.localPath,
              );
              break;
            case "projects.delete":
              await workspaceService.deleteProject(request.id);
              break;
            case "projects.terminal":
              await commandExecutionService.openProjectTerminal(
                request.id,
                platform.defaultShell,
              );
              break;
            case "projects.open": {
              const project = workspaceRepository.getProject(request.id);
              if (!project) throw new Error("Project was not found.");
              if (activePage === "workspace" && vscode.workspace.isTrusted)
                void sendWorkspace(project.id).catch(() => undefined);
              await projectWorkspace.openProject(project.localPath);
              return;
            }
            case "commands.create":
              if (
                request.workingDirectory &&
                request.workingDirectory !== selectedCommandPath
              )
                throw new Error("Command path was not selected by the user.");
              await workspaceService.createCommand(
                undefined,
                request.name,
                request.command,
                platform.operatingSystem,
                platform.defaultShell,
                request.workingDirectory,
                "always",
              );
              selectedCommandPath = undefined;
              break;
            case "commands.delete":
              await workspaceService.deleteCommand(request.id);
              break;
            case "commands.execute":
              await commandExecutionService.execute(request.id);
              break;
            case "environment.search": {
              const names = vscode.workspace.isTrusted
                ? await userEnvironment.search(request.query)
                : [];
              await panel.webview.postMessage({
                type: "environment.results",
                query: request.query,
                names,
                ...(!vscode.workspace.isTrusted
                  ? {
                      message:
                        "Trust this workspace before searching your user environment.",
                    }
                  : {}),
              } satisfies ExtensionResponse);
              return;
            }
            case "environment.configure": {
              if (!vscode.workspace.isTrusted) {
                await vscode.window.showWarningMessage(
                  "Trust this workspace before editing your OS user environment.",
                );
                return;
              }
              if (environmentEditPending) return;
              environmentEditPending = true;
              try {
                const name = await vscode.window.showInputBox({
                  title: "Persistent user environment",
                  value: request.name,
                  prompt:
                    "Non-secret variable name. User scope only; no administrator access.",
                  ignoreFocusOut: true,
                  validateInput: (value) => {
                    try {
                      validateEnvironmentName(value);
                      return undefined;
                    } catch {
                      return "Use a non-secret name; startup/security hooks are blocked.";
                    }
                  },
                });
                if (name === undefined) return;
                validateEnvironmentName(name);
                const choice = await vscode.window.showQuickPick(
                  [
                    { label: "Overwrite", mode: "overwrite" as const },
                    { label: "Append", mode: "append" as const },
                  ],
                  {
                    title: "How should the user environment variable change?",
                    ignoreFocusOut: true,
                  },
                );
                if (!choice) return;
                const value = await vscode.window.showInputBox({
                  title: "Environment value (not a secret)",
                  password: true,
                  ignoreFocusOut: true,
                  prompt:
                    "OS environment values are plaintext. Do not enter tokens or passwords. Append preserves exact text; PATH adds the OS delimiter automatically.",
                  validateInput: (value) =>
                    !value.length ||
                    value.length > 16000 ||
                    /[\r\n\0]/u.test(value)
                      ? "Enter a non-empty single-line value (maximum 16000 characters)."
                      : undefined,
                });
                if (value === undefined) return;
                const change = await userEnvironment.prepare(
                  name,
                  value,
                  choice.mode,
                );
                const approved = await vscode.window.showWarningMessage(
                  `${choice.label} ${name} permanently in ${change.location}? OS environment values are plaintext. Existing processes are not updated. PATH changes affect which programs run. No system-wide settings or credentials are changed.`,
                  { modal: true },
                  "Save user environment",
                );
                if (approved !== "Save user environment") return;
                await change.commit();
                await vscode.window.showInformationMessage(
                  "User environment saved. Open a new shell or sign out/in and fully restart VS Code as needed. Existing processes keep their old environment.",
                );
              } finally {
                environmentEditPending = false;
              }
              return;
            }
            case "environments.create":
              await workspaceService.createEnvironment(
                request.projectId,
                request.name,
                request.description,
                request.variableNames,
              );
              break;
            case "environments.delete":
              await workspaceService.deleteEnvironment(request.id);
              break;
          }
          if (
            request.type.startsWith("notes.") ||
            request.type.startsWith("sticky.")
          )
            await sendNotes(noteQuery);
          else await sendWorkspace();
          await sendHome();
        } catch (error) {
          if (error instanceof JiraBoardRequestSuperseded) return;
          if (request.type === "notes.update") {
            await panel.webview.postMessage({
              type: "notes.saveFailed",
              id: request.id,
            } satisfies ExtensionResponse);
          }
          if (error instanceof DatabaseWriteConflict) {
            await panel.webview.postMessage({
              type: "protocol.error",
              correlation: parsed.correlation,
              code: "operation_failed",
              message: error.message,
            } satisfies ExtensionResponse);
            if (
              request.type === "notes.delete" ||
              request.type === "sticky.delete"
            ) {
              await database
                .refresh()
                .then(() => sendNotes(noteQuery))
                .catch(() => undefined);
            }
            await vscode.window.showErrorMessage(error.message);
            return;
          }
          if (
            request.type.startsWith("ide.") ||
            request.type === "projects.open"
          ) {
            await vscode.window.showErrorMessage(
              error instanceof Error
                ? error.message
                : "Work Deck could not open the selected IDE.",
            );
            return;
          }
          if (request.type.startsWith("environment.")) {
            const message =
              error instanceof UserEnvironmentError
                ? error.message
                : "The user environment operation could not finish. Check OS permissions and retry; no administrator elevation or policy bypass was attempted.";
            if (request.type === "environment.search")
              await panel.webview.postMessage({
                type: "environment.results",
                query: request.query,
                names: [],
                message,
              } satisfies ExtensionResponse);
            else await vscode.window.showErrorMessage(message);
            return;
          }
          if (request.type.startsWith("apps.")) {
            const message =
              request.type === "apps.browse"
                ? "Work Deck could not add that application. Select a local executable application that you are allowed to run."
                : request.type === "apps.launch"
                  ? "Work Deck could not launch that application. Confirm it still exists and is executable."
                  : request.type === "apps.close"
                    ? "Work Deck could not close that application. Save your work and close it from the application."
                    : "Work Deck could not remove that application. Close it first if it is running.";
            await vscode.window.showErrorMessage(message);
            await panel.webview.postMessage({
              type: "protocol.error",
              correlation: parsed.correlation,
              code: "operation_failed",
              message,
            } satisfies ExtensionResponse);
            return;
          }
          if (
            request.type === "jira.connect" ||
            request.type === "confluence.connect"
          ) {
            const provider = request.type.startsWith("jira")
              ? "jira"
              : "confluence";
            const message = connectionErrorMessage(provider, error);
            await panel.webview.postMessage({
              type: "integration.error",
              provider,
              message,
            } satisfies ExtensionResponse);
            if (shouldOfferProxySettings(error)) {
              const action = await vscode.window.showErrorMessage(
                message,
                "Open Proxy Settings",
                "Extension-only Proxy",
              );
              if (action === "Open Proxy Settings")
                await vscode.commands.executeCommand(
                  "workbench.action.openSettings",
                  "proxy",
                );
              if (action === "Extension-only Proxy") await configureProxy();
            }
            return;
          }
          await panel.webview.postMessage({
            type: "protocol.error",
            correlation: parsed.correlation,
            code: "operation_failed",
            message: "Work Deck could not complete the requested operation.",
          } satisfies ExtensionResponse);
        }
      },
    );

    const refreshWindow = async (): Promise<void> => {
      try {
        await database.refresh();
        if (!webviewReady || !panel.visible) return;
        await jsonCalendars.syncExclusions();
        await sendNotes(noteQuery);
        if (activePage === "workspace") await sendWorkspace();
        if (activePage === "jira") await sendLocalJira();
        if (activePage === "search") await sendSearch(searchQuery);
        if (activePage === "calendar")
          await panel.webview.postMessage({
            type: "calendar.invalidated",
          } satisfies ExtensionResponse);
        await sendHome();
      } catch (error) {
        void vscode.window.showErrorMessage(
          error instanceof DatabaseWriteConflict
            ? error.message
            : "Work Deck could not refresh local data.",
        );
      }
    };
    const focusSubscription = vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) void refreshWindow();
    });
    const viewStateSubscription = panel.onDidChangeViewState(() => {
      if (!panel.visible) webviewReady = false;
    });
    panel.onDidDispose(() => {
      showExistingDashboard = undefined;
      panelDisposed = true;
      focusSubscription.dispose();
      viewStateSubscription.dispose();
      workspaceRevision++;
      clearTimeout(nextMeetingTimer);
      clearInterval(calendarRefreshTimer);
      messageSubscription.dispose();
      appChangeSubscription.dispose();
      if (dashboardFocusMode) void toggleDashboardFocusMode();
      else void restoreFocusPreferences();
    });
  };

  const launchDashboard = () => showDevDashboardV1();
  const openDevDashboardV1 = vscode.commands.registerCommand(
    OPEN_COMMAND,
    launchDashboard,
  );
  const dockedDashboard = vscode.window.createTreeView<vscode.TreeItem>(
    "devdashboardv1.sidebar",
    {
      treeDataProvider: {
        getTreeItem: (item) => item,
        getChildren: () => [],
      },
    },
  );
  const dockVisibility = dockedDashboard.onDidChangeVisibility(
    async ({ visible }) => {
      if (!visible) return;
      await vscode.commands.executeCommand("workbench.action.closeSidebar");
      await launchDashboard();
    },
  );
  const dockCommand = vscode.commands.registerCommand(
    "devdashboardv1.dock",
    launchDashboard,
  );
  const openSearch = vscode.commands.registerCommand(SEARCH_COMMAND, () =>
    showDevDashboardV1("search"),
  );
  const openGuide = vscode.commands.registerCommand(GUIDE_COMMAND, () =>
    showDevDashboardV1("home", true),
  );
  const snapshotCommand = vscode.commands.registerCommand(
    SNAPSHOT_COMMAND,
    async () => {
      try {
        await database.createSnapshot();
        await vscode.window.showInformationMessage(
          "Database snapshot saved locally. Snapshots contain private local data but no SecretStorage credentials. The latest 10 are retained.",
        );
      } catch {
        await vscode.window.showErrorMessage(
          "Database snapshot could not be saved. Check disk space and storage permissions. No restore was performed.",
        );
      }
    },
  );
  const restoreCommand = vscode.commands.registerCommand(
    RESTORE_COMMAND,
    async () => {
      try {
        const selected = await selectRestore();
        if (!selected) return;
        await database.restoreSnapshot(selected);
        confluenceService.clearReaderCache();
        await vscode.commands.executeCommand("workbench.action.reloadWindow");
      } catch {
        await vscode.window.showErrorMessage(
          "Database restore could not finish. Invalid snapshots are rejected before replacing data. Check permissions/disk space; if replacement succeeded but reload failed, run Developer: Reload Window before editing.",
        );
      }
    },
  );
  const openLegacyDevWorkspace = vscode.commands.registerCommand(
    LEGACY_OPEN_COMMAND,
    launchDashboard,
  );
  const openLegacySearch = vscode.commands.registerCommand(
    LEGACY_SEARCH_COMMAND,
    () => showDevDashboardV1("search"),
  );

  context.subscriptions.push(
    openDevDashboardV1,
    dockedDashboard,
    dockVisibility,
    dockCommand,
    openSearch,
    openGuide,
    snapshotCommand,
    restoreCommand,
    openLegacyDevWorkspace,
    openLegacySearch,
  );
  await launchDashboard();
}

export function deactivate(): void {
  // No resources survive extension deactivation in the scaffold.
}
