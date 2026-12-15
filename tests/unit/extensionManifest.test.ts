import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";

interface ExtensionManifest {
  readonly name?: string;
  readonly publisher?: string;
  readonly displayName?: string;
  readonly description?: string;
  readonly keywords?: readonly string[];
  readonly activationEvents?: readonly string[];
  readonly icon?: string;
  readonly contributes?: {
    readonly viewsWelcome?: readonly unknown[];
    readonly viewsContainers?: {
      readonly activitybar?: ReadonlyArray<{ id: string; icon: string }>;
    };
    readonly views?: Record<
      string,
      ReadonlyArray<{ id: string; type: string }>
    >;
    readonly commands?: ReadonlyArray<{
      readonly command?: string;
      readonly title?: string;
    }>;
    readonly keybindings?: ReadonlyArray<{
      readonly command?: string;
      readonly key?: string;
      readonly mac?: string;
    }>;
  };
  readonly main?: string;
  readonly extensionKind?: readonly string[];
}

function readManifest(): ExtensionManifest {
  const manifestPath = resolve(__dirname, "../../../package.json");
  return JSON.parse(readFileSync(manifestPath, "utf8")) as ExtensionManifest;
}

void describe("Extension manifest", () => {
  void it("uses searchable Work Deck branding without changing the extension ID", () => {
    const manifest = readManifest();
    assert.equal(manifest.name, "devdashboardv1");
    assert.equal(manifest.publisher, "BrahmaByte");
    assert.equal(
      manifest.displayName,
      "Work Deck — Jira, Confluence & Dev Planner",
    );
    assert.match(manifest.description ?? "", /Jira.*Confluence.*GitHub/u);
    for (const keyword of [
      "work deck",
      "developer-dashboard",
      "jira",
      "confluence",
      "github",
      "calendar",
    ])
      assert.ok(manifest.keywords?.includes(keyword));
  });
  void it("closes the empty launcher and shares the dashboard command with the dock", async () => {
    const host = readFileSync(
      resolve(__dirname, "../../../src/extension/extension.ts"),
      "utf8",
    );
    const code = host
      .slice(
        host.indexOf("  const launchDashboard ="),
        host.indexOf("  const openSearch ="),
      )
      .replace("<vscode.TreeItem>", "");
    let visibility!: (event: { visible: boolean }) => Promise<void>;
    let launches = 0;
    const closed: string[] = [];
    const commands = new Map<string, () => void>();
    const context = {
      OPEN_COMMAND: "devdashboardv1.open",
      showDevDashboardV1: () => {
        launches++;
      },
      vscode: {
        ViewColumn: { One: 1 },
        window: {
          createTreeView: (
            id: string,
            options: { treeDataProvider: { getChildren: () => unknown[] } },
          ) => {
            assert.equal(id, "devdashboardv1.sidebar");
            assert.deepEqual(options.treeDataProvider.getChildren().length, 0);
            return {
              onDidChangeVisibility: (listener: typeof visibility) => {
                visibility = listener;
              },
            };
          },
        },
        commands: {
          executeCommand: (id: string) => {
            closed.push(id);
            return Promise.resolve();
          },
          registerCommand: (id: string, command: () => void) => {
            commands.set(id, command);
          },
        },
      },
    };
    runInNewContext(code, context);
    await visibility({ visible: false });
    assert.equal(launches, 0);
    assert.equal(closed.length, 0);
    await visibility({ visible: true });
    assert.equal(launches, 1);
    assert.deepEqual(closed, ["workbench.action.closeSidebar"]);
    assert.equal(commands.size, 2);
    assert.equal(
      commands.get("devdashboardv1.dock"),
      commands.get("devdashboardv1.open"),
    );
    commands.get("devdashboardv1.open")?.();
    assert.equal(launches, 2);
  });
  void it("contributes a native dockable dashboard with a packaged generic icon", () => {
    const manifest = readManifest();
    assert.equal(manifest.contributes?.viewsWelcome, undefined);
    assert.deepEqual(manifest.contributes?.views?.devdashboardv1, [
      { id: "devdashboardv1.sidebar", name: "Dashboard" },
    ]);
    const container = manifest.contributes?.viewsContainers?.activitybar?.[0];
    assert.equal(container?.id, "devdashboardv1");
    assert.match(
      readFileSync(resolve(__dirname, "../../../", container.icon), "utf8"),
      /<svg/u,
    );
    assert.ok(
      manifest.contributes?.commands?.some(
        (entry) => entry.command === "devdashboardv1.dock",
      ),
    );
    const host = readFileSync(
      resolve(__dirname, "../../../src/extension/extension.ts"),
      "utf8",
    );
    assert.match(host, /createTreeView<vscode.TreeItem>/u);
    assert.match(host, /if \(!visible\) return/u);
    assert.match(host, /executeCommand\("workbench.action.closeSidebar"\)/u);
    assert.match(host, /panel\.reveal\(panel\.viewColumn, false\)/u);
    assert.doesNotMatch(host, /registerWebviewViewProvider|dockedView/u);
  });
  void it("provides native database snapshot and restore commands", () => {
    const manifest = readManifest();
    for (const suffix of ["snapshot", "restore"]) {
      const command = `devdashboardv1.database.${suffix}`;
      assert.ok(manifest.activationEvents?.includes(`onCommand:${command}`));
      assert.ok(
        manifest.contributes?.commands?.some(
          (entry) => entry.command === command,
        ),
      );
    }
  });
  void it("activates the dashboard after startup and provides a replay command", () => {
    const manifest = readManifest();
    assert.ok(manifest.activationEvents?.includes("onStartupFinished"));
    assert.ok(
      manifest.contributes?.commands?.some(
        ({ command }) => command === "devdashboardv1.guide",
      ),
    );
  });
  void it("uses the packaged Work Deck Marketplace icon", () => {
    assert.equal(readManifest().icon, "assets/devdashboardv1-icon.png");
  });

  void it("uses full-width native Zen Mode and full screen", () => {
    const host = readFileSync(
      resolve(__dirname, "../../../src/extension/extension.ts"),
      "utf8",
    );
    assert.match(host, /workbench\.action\.toggleZenMode/u);
    assert.match(host, /update\(\s*"showTabs",\s*"none"/u);
    assert.match(host, /update\(\s*"centerLayout",\s*false/u);
    assert.match(host, /update\("fullScreen", true/u);
    assert.match(host, /"customTitleBarVisibility",\s*"never"/u);
    assert.match(host, /restoreFocusPreferences/u);
    assert.doesNotMatch(host, /workbench\.action\.toggleCenteredLayout/u);
  });

  void it("registers the Work Deck open command", () => {
    const manifest = readManifest();

    assert.equal(manifest.main, "./dist/src/extension/extension.js");
    assert.ok(
      manifest.activationEvents?.includes("onCommand:devdashboardv1.open"),
    );
    assert.ok(
      manifest.contributes?.commands?.some(
        ({ command, title }) =>
          command === "devdashboardv1.open" && title === "Open Dashboard",
      ),
    );
  });

  void it("runs on the local UI host for desktop application control", () => {
    assert.deepEqual(readManifest().extensionKind, ["ui"]);
  });
  void it("registers the global search command and shortcut", () => {
    const manifest = readManifest();
    assert.ok(
      manifest.activationEvents?.includes("onCommand:devdashboardv1.search"),
    );
    assert.ok(
      manifest.contributes?.commands?.some(
        ({ command }) => command === "devdashboardv1.search",
      ),
    );
    assert.ok(
      manifest.contributes?.keybindings?.some(
        ({ command, key, mac }) =>
          command === "devdashboardv1.search" &&
          key === "ctrl+alt+k" &&
          mac === "cmd+alt+k",
      ),
    );
  });
});
