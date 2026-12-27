import { AsyncLocalStorage } from "node:async_hooks";
import { HolidayExclusions } from "../infrastructure/calendar/holidayExclusions";
import * as vscode from "vscode";

import { NoteService } from "../application/services/noteService";
import { CalendarService } from "../application/services/calendarService";
import {
  JsonCalendarService,
  maxJsonCalendarBytes,
} from "../application/services/jsonCalendarService";
import { GitHubService } from "../application/services/githubService";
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
import {
  connectionErrorMessage,
  shouldOfferProxySettings,
} from "../application/services/integrationError";
import {
  JiraBoardRequestSuperseded,
  JiraService,
} from "../application/services/jiraService";
import { WorkspaceService } from "../application/services/workspaceService";
import { UrlGroupService } from "../application/services/urlGroupService";
import { DeveloperApplicationService } from "../application/services/developerApplicationService";
import { prepareDatabasePath } from "../infrastructure/database/location";
import { DatabaseWriteConflict } from "../infrastructure/database/localDatabase";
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

import { createGitHubRequestHandler } from "./requests/github";
import { handleCalendarRequest } from "./requests/calendar";
import { createWorkspaceRequestHandler } from "./requests/workspace";
import { handleNotesRequest } from "./requests/notes";

import { createConfluenceRequestHandler } from "./requests/confluence";

import { createJiraRequestHandler } from "./requests/jira";
import {
  openOrRecoverDatabase,
  selectDatabaseRestoreSnapshot,
} from "./databaseRecovery";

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
  const statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100,
  );
  statusBar.name = "Work Deck";
  statusBar.command = OPEN_COMMAND;
  let statusBarPrCount = 0;
  let statusBarJiraCount = 0;
  const updateStatusBar = () => {
    const parts: string[] = [];
    if (statusBarPrCount > 0)
      parts.push(`$(git-pull-request) ${statusBarPrCount}`);
    if (statusBarJiraCount > 0)
      parts.push(`$(checklist) ${statusBarJiraCount}`);
    if (!parts.length) {
      statusBar.hide();
      return;
    }
    statusBar.text = parts.join(" · ");
    statusBar.tooltip = "Open Work Deck";
    statusBar.show();
  };
  const databasePath = await prepareDatabasePath(
    context.globalStorageUri.fsPath,
  );
  const selectRestore = () => selectDatabaseRestoreSnapshot(databasePath);
  const database = await openOrRecoverDatabase(databasePath);
  if (!database) return;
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
  const handleGitHubRequest = createGitHubRequestHandler({
    githubService,
    githubClone: new VscodeGitHubClone(context.secrets),
    hasProject: (path) =>
      workspaceRepository
        .getState()
        .projects.some((project) => project.localPath === path),
    createProject: (name, path) => workspaceService.createProject(name, path),
  });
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
    let panelDisposed = false;
    let webviewGeneration = 0;
    let startingGeneration: number | undefined;
    const deliveryScope = new AsyncLocalStorage<number>();
    let dashboardFocusMode = false;
    let focusPreferences:
      | {
          readonly showTabs?: string;
          readonly centerLayout?: boolean;
          readonly fullScreen?: boolean;
          readonly titleBar?: string;
        }
      | undefined;
    const configureProxy = async () => {
      if (!(await extensionProxy.configure())) return;
      confluenceRequests.invalidate();
      await panel.webview.postMessage({
        type: "confluence.reloadDocuments",
      } satisfies ExtensionResponse);
    };
    let noteQuery = "";
    let searchQuery = "";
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

    const isCurrentDelivery = (): boolean =>
      !panelDisposed && deliveryScope.getStore() === webviewGeneration;
    const post = (response: ExtensionResponse): Thenable<boolean> => {
      if (response.type === "github.pullRequests.state") {
        statusBarPrCount = response.state.connected
          ? response.state.reviewRequested.length
          : 0;
        updateStatusBar();
      } else if (response.type === "home.state") {
        statusBarJiraCount = response.state.recentJiraIssues?.length ?? 0;
        updateStatusBar();
      }
      return isCurrentDelivery()
        ? panel.webview.postMessage(response)
        : Promise.resolve(false);
    };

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
      post({
        type: "shell.state",
        page: activePage,
        platform: platform.operatingSystem,
      } satisfies ExtensionResponse);

    const sendNotes = (query = ""): Thenable<boolean> => {
      noteQuery = query;
      const state = noteService.getState(query);
      return post({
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
      if (revision !== workspaceRevision || !isCurrentDelivery()) return false;
      const checkUpstream =
        activePage === "workspace" && vscode.workspace.isTrusted;
      const sent = await post({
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
            isCurrentDelivery()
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
            if (revision !== workspaceRevision || !isCurrentDelivery()) return;
            await post({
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
      post({
        type: "ide.state",
        ides: projectWorkspace.ides(),
      } satisfies ExtensionResponse);
    let nextMeetingTimer: ReturnType<typeof setTimeout> | undefined;
    const calendarCards = (previousDay?: string) => {
      const now = new Date();
      const entries = calendarService.getState(now.getFullYear()).entries;
      const { today, refreshAt, meetings } = homeMeetings(entries, now);
      clearTimeout(nextMeetingTimer);
      nextMeetingTimer = setTimeout(
        () => {
          if (webviewReady && isCurrentDelivery())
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
      if (!isCurrentDelivery()) return;
      await post({
        type: "home.meetings",
        state: calendarCards(previousDay),
      } satisfies ExtensionResponse);
    };
    let latestHomeRequest = 0;
    let latestRecentRefresh = 0;
    let deliveredRevision: string | undefined;
    const sendHome = async (refreshRecent = false): Promise<boolean> => {
      const refresh = refreshRecent ? ++latestRecentRefresh : undefined;
      let request = refreshRecent ? latestHomeRequest : ++latestHomeRequest;
      const recent = await jiraService.getRecentIssues(refreshRecent);
      if (refresh !== undefined) {
        if (!isCurrentDelivery() || refresh !== latestRecentRefresh)
          return false;
        request = ++latestHomeRequest;
      }
      if (!isCurrentDelivery() || request !== latestHomeRequest) return false;
      const state = homeService.getState();
      const developerApplications = await Promise.all(
        state.developerApplications.map(async (application) => ({
          ...application,
          iconDataUrl: await developerApplicationIcons.getIcon(
            developerApplicationService.getIconSource(application.id),
          ),
        })),
      );
      if (!isCurrentDelivery() || request !== latestHomeRequest) return false;
      return post({
        type: "home.state",
        state: {
          ...state,
          recentJiraIssues: recent.issues,
          recentJiraSprints: recent.sprints,
          recentJiraMessage: recent.message,
          developerApplications,
          ...calendarCards(),
        },
      } satisfies ExtensionResponse);
    };
    let calendarRefreshPending = false;
    const refreshConfiguredCalendars = async (): Promise<void> => {
      if (
        calendarRefreshPending ||
        !isCurrentDelivery() ||
        !webviewReady ||
        !panel.visible
      )
        return;
      calendarRefreshPending = true;
      try {
        await jsonCalendars.loadSaved();
        if (!isCurrentDelivery() || !webviewReady || !panel.visible) return;
        await post({
          type: "calendar.sources",
          sources: jsonCalendars.sources(),
        } satisfies ExtensionResponse);
        if (activePage === "calendar") {
          await post({
            type: "calendar.invalidated",
          } satisfies ExtensionResponse);
        }
        await sendCalendarCards();
      } catch {
        if (isCurrentDelivery() && webviewReady && panel.visible)
          void vscode.window.showWarningMessage(
            "Work Deck could not refresh imported calendars.",
          );
      } finally {
        calendarRefreshPending = false;
      }
    };
    const calendarRefreshTimer = setInterval(
      () =>
        void deliveryScope.run(webviewGeneration, refreshConfiguredCalendars),
      5 * 60_000,
    );
    let prRefreshPending = false;
    const pullRequestsRefreshTimer = setInterval(() => {
      if (
        !webviewReady ||
        !panel.visible ||
        panelDisposed ||
        activePage !== "home" ||
        prRefreshPending
      )
        return;
      prRefreshPending = true;
      void deliveryScope
        .run(webviewGeneration, async () => {
          const state = await githubService.pullRequestsState();
          await post({ type: "github.pullRequests.state", state });
        })
        .catch(() => undefined)
        .finally(() => {
          prRefreshPending = false;
        });
    }, 5 * 60_000);
    const appChangeSubscription = developerApplicationService.onDidChange(
      () => {
        if (webviewReady)
          void deliveryScope
            .run(webviewGeneration, sendHome)
            .catch(() => undefined);
      },
    );
    const sendJira = async (): Promise<boolean> =>
      post({
        type: "jira.state",
        state: await jiraService.refresh(),
      } satisfies ExtensionResponse);
    const sendLocalJira = () =>
      post({
        type: "jira.local.state",
        state: jiraService.boardState(),
      } satisfies ExtensionResponse);
    const sendSearch = (query = ""): Thenable<boolean> => {
      searchQuery = query;
      return post({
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
        await post({
          type: "walkthrough.state",
          mode,
          version,
        } satisfies ExtensionResponse);
      }
    };

    showExistingDashboard = (page, replay = false) =>
      deliveryScope.run(webviewGeneration, async () => {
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
      });

    const confluenceRequests = createConfluenceRequestHandler({
      confluenceService,
      noteService,
      getNote: (id) => noteRepository.get(id),
      post,
      showNotes: async () => {
        activePage = "notes";
        await sendState();
        await sendNotes();
      },
    });
    const handleJiraRequest = createJiraRequestHandler({
      jiraService,
      sendJira,
      sendLocalJira,
      sendHome,
      post,
    });
    const handleWorkspaceRequest = createWorkspaceRequestHandler({
      workspaceService,
      workspaceRepository,
      commandExecutionService,
      projectWorkspace,
      platform,
      sendWorkspace,
      sendIdeState,
      sendHome,
      post,
      isWorkspaceActive: () => activePage === "workspace",
    });
    const receiveMessageInCurrentWebviewGeneration = (
      handler: (message: unknown) => Promise<void>,
    ) =>
      panel.webview.onDidReceiveMessage((message: unknown) =>
        deliveryScope.run(webviewGeneration, () => handler(message)),
      );
    const messageSubscription = receiveMessageInCurrentWebviewGeneration(
      async (message: unknown) => {
        const parsed = parseWebviewRequest(message);
        if (!parsed.ok) {
          await post({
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
            case "calendar.json.add":
            case "calendar.json.refresh":
            case "calendar.json.remove":
            case "calendar.json.event":
            case "calendar.json.open":
              await handleCalendarRequest(request, parsed.correlation, {
                calendarService,
                jsonCalendars,
                post,
                sendHome,
                sendCalendarCards,
              });
              return;
            case "github.pullRequests.refresh":
            case "github.pullRequests.more":
            case "github.pullRequests.diff":
            case "github.pullRequests.open":
            case "github.pullRequests.review":
            case "github.status":
            case "github.configure":
            case "github.disconnect":
            case "github.refresh":
            case "github.discoverMore":
            case "github.repositories":
            case "github.clone":
              await handleGitHubRequest(request, post, sendWorkspace);
              return;
            case "network.configure":
              await configureProxy();
              return;
            case "walkthrough.open":
              await post({
                type: "walkthrough.state",
                mode: "tour",
                version,
              } satisfies ExtensionResponse);
              return;
            case "shell.fullscreen":
              await toggleDashboardFocusMode();
              return;
            case "shell.ready": {
              const generation = webviewGeneration;
              if (webviewReady || startingGeneration === generation) return;
              startingGeneration = generation;
              try {
                await database.refresh();
                const initialRevision = database.currentRevision;
                if (!isCurrentDelivery()) return;
                await jsonCalendars.loadSaved();
                if (!isCurrentDelivery()) return;
                webviewReady = true;
                deliveredRevision = initialRevision;
                await sendState();
                await sendIdeState();
                await post({
                  type: "calendar.sources",
                  sources: jsonCalendars.sources(),
                } satisfies ExtensionResponse);
                await sendWalkthrough();
                await sendNotes();
                if (!isCurrentDelivery()) return;
                void sendHome(true).catch(() => undefined);
                if (activePage === "workspace") await sendWorkspace();
                if (!isCurrentDelivery()) return;
                if (activePage === "search") await sendSearch();
                await Promise.all([
                  sendJira(),
                  confluenceRequests.refreshConnection(),
                ]);
              } finally {
                if (startingGeneration === generation)
                  startingGeneration = undefined;
              }
              return;
            }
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
              await post({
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
              await post({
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
                await post({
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
            case "confluence.connect":
            case "confluence.refresh":
            case "confluence.disconnect":
            case "confluence.search":
            case "confluence.link.open":
            case "confluence.open":
            case "confluence.reader":
            case "confluence.preview":
            case "confluence.bookmark":
            case "confluence.export":
              await confluenceRequests.handle(request);
              return;
            case "jira.connect":
            case "jira.refresh":
            case "jira.more":
            case "jira.disconnect":
            case "jira.issue":
            case "jira.actions":
            case "jira.assign":
            case "jira.transition":
            case "jira.comments":
            case "jira.comment.add":
            case "jira.open":
            case "jira.search":
            case "jira.filters":
            case "jira.preset":
            case "jira.local.create":
            case "jira.local.move":
            case "jira.local.delete":
              await handleJiraRequest(request);
              return;
            case "navigation.select":
              activePage = request.page;
              await sendState();
              if (activePage === "settings")
                await post({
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
                await confluenceRequests.refreshConnection();
              if (activePage === "search") await sendSearch();
              return;
            case "notes.refresh":
            case "notes.create":
            case "notes.update":
            case "notes.delete":
            case "sticky.create":
            case "sticky.update":
            case "sticky.delete":
              await handleNotesRequest(request, {
                noteService,
                getUpdatedAt: (id) => noteRepository.get(id).updatedAt,
                post,
                sendNotes: (query = noteQuery) => sendNotes(query),
                sendHome,
              });
              return;
            case "workspace.refresh":
            case "ide.configure":
            case "ide.remove":
            case "projects.browse":
            case "commands.browse":
            case "projects.create":
            case "projects.update":
            case "projects.delete":
            case "projects.terminal":
            case "projects.open":
            case "commands.create":
            case "commands.delete":
            case "commands.execute":
              await handleWorkspaceRequest(request);
              return;
            case "environment.search": {
              const names = vscode.workspace.isTrusted
                ? await userEnvironment.search(request.query)
                : [];
              await post({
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
          await sendWorkspace();
          await sendHome();
        } catch (error) {
          if (!isCurrentDelivery()) return;
          if (error instanceof JiraBoardRequestSuperseded) return;
          if (request.type === "notes.update") {
            await post({
              type: "notes.saveFailed",
              id: request.id,
            } satisfies ExtensionResponse);
          }
          if (error instanceof DatabaseWriteConflict) {
            await post({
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
              await post({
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
            await post({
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
            await post({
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
          await post({
            type: "protocol.error",
            correlation: parsed.correlation,
            code: "operation_failed",
            message: "Work Deck could not complete the requested operation.",
          } satisfies ExtensionResponse);
        }
      },
    );

    let windowRefreshPending = false;
    let windowRefreshQueued = false;
    const refreshWindow = async (): Promise<void> => {
      if (!isCurrentDelivery() || !webviewReady || !panel.visible) return;
      if (windowRefreshPending) {
        windowRefreshQueued = true;
        return;
      }
      windowRefreshPending = true;
      try {
        await database.refresh();
        const revision = database.currentRevision;
        const databaseChanged = revision !== deliveredRevision;
        const holidaysChanged = await jsonCalendars.syncExclusions();
        if (!isCurrentDelivery() || !webviewReady || !panel.visible) return;
        const notesDelivered = !databaseChanged || (await sendNotes(noteQuery));
        if (activePage === "workspace") await sendWorkspace();
        if (databaseChanged && activePage === "jira") await sendLocalJira();
        if (databaseChanged && activePage === "search")
          await sendSearch(searchQuery);
        if ((databaseChanged || holidaysChanged) && activePage === "calendar")
          await post({
            type: "calendar.invalidated",
          } satisfies ExtensionResponse);
        if (databaseChanged) {
          if ((await sendHome()) && notesDelivered && isCurrentDelivery())
            deliveredRevision = revision;
        } else await sendCalendarCards();
      } catch (error) {
        if (!isCurrentDelivery()) return;
        void vscode.window.showErrorMessage(
          error instanceof DatabaseWriteConflict
            ? error.message
            : "Work Deck could not refresh local data.",
        );
      } finally {
        windowRefreshPending = false;
        if (windowRefreshQueued) {
          windowRefreshQueued = false;
          void deliveryScope.run(webviewGeneration, refreshWindow);
        }
      }
    };
    const focusSubscription = vscode.window.onDidChangeWindowState((state) => {
      if (state.focused)
        void deliveryScope.run(webviewGeneration, refreshWindow);
    });
    const viewStateSubscription = panel.onDidChangeViewState(() => {
      if (!panel.visible) {
        webviewReady = false;
        webviewGeneration++;
        clearTimeout(nextMeetingTimer);
      }
    });
    panel.onDidDispose(() => {
      showExistingDashboard = undefined;
      panelDisposed = true;
      focusSubscription.dispose();
      viewStateSubscription.dispose();
      workspaceRevision++;
      clearTimeout(nextMeetingTimer);
      clearInterval(calendarRefreshTimer);
      clearInterval(pullRequestsRefreshTimer);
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
    statusBar,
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
