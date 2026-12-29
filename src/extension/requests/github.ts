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
    | "pullRequestsState"
    | "pullRequestUrl"
    | "pullRequestFiles"
    | "reviewPullRequest"
  > &
    Partial<Pick<GitHubService, "pullRequestsFilters">>;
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
      case "github.pullRequests.more": {
        const active = githubService.pullRequestsFilters?.();
        const parts = [
          "is:pr",
          "is:open",
          request.tab === "review" ? "review-requested:@me" : "author:@me",
        ];
        if (active?.org) parts.push("user:" + active.org);
        if (request.tab === "review" && active?.author)
          parts.push("author:" + active.author);
        parts.push("sort:updated-desc");
        await vscode.env.openExternal(
          vscode.Uri.parse(
            "https://github.com/pulls?q=" + encodeURIComponent(parts.join(" ")),
          ),
        );
        return;
      }
      case "github.pullRequests.refresh":
        try {
          await post({
            type: "github.pullRequests.state",
            state: await githubService.pullRequestsState(request.filters),
          });
        } catch (error) {
          await post({
            type: "github.pullRequests.state",
            state: {
              connected: true,
              reviewRequested: [],
              authored: [],
              message:
                error instanceof GitHubError
                  ? error.message
                  : "Pull requests could not be loaded. Check GitHub access and retry.",
            },
          });
        }
        return;
      case "github.pullRequests.open":
        try {
          const url = await githubService.pullRequestUrl(request.id);
          await vscode.env.openExternal(vscode.Uri.parse(url));
        } catch (error) {
          void vscode.window.showErrorMessage(
            error instanceof GitHubError
              ? error.message
              : "Pull request could not be opened.",
          );
        }
        return;
      case "github.pullRequests.diff":
        try {
          const result = await githubService.pullRequestFiles(request.id);
          await post({
            type: "github.pullRequests.diff",
            requestId: request.requestId,
            pr: result.pr,
            files: result.files,
          });
        } catch (error) {
          await post({
            type: "github.pullRequests.diffError",
            requestId: request.requestId,
            message:
              error instanceof GitHubError
                ? error.message
                : "Pull request diff could not be loaded.",
          });
        }
        return;
      case "github.pullRequests.review": {
        const approve = request.decision === "approve";
        const comment = await vscode.window.showInputBox({
          title: approve
            ? `Approve ${request.id}`
            : `Request changes on ${request.id}`,
          prompt: approve
            ? "Optional approval comment"
            : "Enter a review comment explaining the requested changes",
          ignoreFocusOut: true,
          validateInput: (value) => {
            if (!approve && !value.trim())
              return "A comment is required when requesting changes.";
            if (value.length > 4000)
              return "Comment must be at most 4000 characters.";
            return undefined;
          },
        });
        if (comment === undefined) return;
        const actionLabel = approve ? "Approve" : "Request changes";
        const confirmed = await vscode.window.showWarningMessage(
          `${actionLabel} on ${request.id}?`,
          { modal: true },
          actionLabel,
        );
        if (confirmed !== actionLabel) return;
        try {
          await githubService.reviewPullRequest(
            request.id,
            request.decision,
            comment,
            request.headSha,
          );
        } catch (error) {
          void vscode.window.showErrorMessage(
            error instanceof GitHubError
              ? error.message
              : "Review could not be submitted. No automatic retry was attempted.",
          );
          return;
        }
        void vscode.window.showInformationMessage(
          `${approve ? "Approved" : "Requested changes on"} ${request.id}.`,
        );
        try {
          await post({
            type: "github.pullRequests.state",
            state: await githubService.pullRequestsState(),
          });
        } catch {
          void vscode.window.showWarningMessage(
            "Review submitted. Refresh the inbox to see updated results.",
          );
        }
        return;
      }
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
