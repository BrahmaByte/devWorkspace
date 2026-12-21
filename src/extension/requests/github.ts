import * as vscode from "vscode";

import {
  GitHubError,
  type GitHubService,
} from "../../application/services/githubService";
import type { GitHubState } from "../../domain/github";
import type { VscodeGitHubClone } from "../../infrastructure/vscode/vscodeGitHubClone";
import type {
  ExtensionResponse,
  WebviewRequest,
} from "../../webview/protocol/messages";

type GitHubOperation = Exclude<
  Extract<WebviewRequest, { type: `github.${string}` }>,
  { type: "github.tokenHelp" }
>;

export function createGitHubRequestHandler({
  githubService,
  githubClone,
  hasProject,
  createProject,
}: {
  githubService: Pick<
    GitHubService,
    | "state"
    | "connect"
    | "refresh"
    | "disconnect"
    | "discoverMore"
    | "browse"
    | "repository"
  >;
  githubClone: Pick<VscodeGitHubClone, "clone">;
  hasProject: (path: string) => boolean;
  createProject: (name: string, path: string) => Promise<unknown>;
}) {
  let githubOperationPending = false;
  return async function handleGitHubRequest(
    request: GitHubOperation,
    post: (response: ExtensionResponse) => Thenable<boolean>,
    sendWorkspace: () => Promise<boolean>,
  ): Promise<void> {
    switch (request.type) {
      case "github.status":
        await post({
          type: "github.state",
          statusOnly: true,
          state: await githubService.state(),
        });
        return;
      case "github.configure":
      case "github.disconnect":
      case "github.refresh":
      case "github.discoverMore":
      case "github.repositories":
      case "github.clone": {
        if (githubOperationPending) {
          await post({
            type: "github.state",
            state: await githubService.state(
              "A GitHub operation is already running.",
            ),
          });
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
            await post({
              type: "github.state",
              state: await githubService.browse(request.owner, request.more),
            });
            return;
          } else {
            if (request.type !== "github.clone") return;
            const repo = await githubService.repository(request.id);
            const localPath = await githubClone.clone(repo);
            if (localPath) {
              if (!hasProject(localPath))
                await createProject(repo.name, localPath);
              await sendWorkspace();
              await vscode.window.showInformationMessage(
                "Cloned repository added to Project launcher.",
              );
            }
          }
          await post({
            type: "github.state",
            state: await githubService.state(),
          });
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
          await post({
            type: "github.state",
            state,
          });
          void vscode.window.showErrorMessage(message);
        } finally {
          githubOperationPending = false;
        }
        return;
      }
    }
  };
}
