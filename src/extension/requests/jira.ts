import * as vscode from "vscode";
import { isAtlassianCloud } from "../../application/services/atlassianAuth";
import type {
  ExtensionResponse,
  WebviewRequest,
} from "../../webview/protocol/messages";
import type { JiraService } from "../../application/services/jiraService";
import { jiraQuickFilters } from "../../domain/jira/models";

export function createJiraRequestHandler({
  jiraService,
  sendJira,
  sendLocalJira,
  sendHome,
  post: publish,
}: {
  jiraService: JiraService;
  sendJira: () => Promise<boolean>;
  sendLocalJira: () => Thenable<boolean>;
  sendHome: (refresh?: boolean) => Promise<boolean>;
  post: (response: ExtensionResponse) => Thenable<boolean>;
}) {
  const pendingCommentConfirmations = new Set<string>();
  const pendingJiraActions = new Set<string>();
  const latestReads = new Map<string, symbol>();
  async function handle(
    request: Extract<WebviewRequest, { type: `jira.${string}` }>,
  ): Promise<void> {
    const read = [
      "jira.issue",
      "jira.actions",
      "jira.comments",
      "jira.filters",
    ].includes(request.type);
    const token = Symbol();
    if (read) latestReads.set(request.type, token);
    const post = (response: ExtensionResponse) =>
      !read || latestReads.get(request.type) === token
        ? publish(response)
        : Promise.resolve(false);
    switch (request.type) {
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
        latestReads.clear();
        await post({
          type: "jira.state",
          state: await jiraService.connect(
            "Jira",
            request.baseUrl,
            token,
            email,
          ),
        });
        await sendHome(true);
        return;
      }
      case "jira.refresh":
        await sendJira();
        await sendHome(true);
        return;
      case "jira.more":
        await post({
          type: "jira.state",
          state: await jiraService.refresh(true),
        });
        return;
      case "jira.disconnect":
        latestReads.clear();
        await jiraService.disconnect();
        await sendJira();
        await sendHome();
        return;
      case "jira.issue":
        try {
          await post({
            type: "jira.issue",
            issue: await jiraService.getIssue(request.issueKey),
          });
        } catch {
          await post({
            type: "jira.viewer.error",
            issueKey: request.issueKey,
            target: "issue",
            message:
              "Could not load this issue. Check Jira connection and Browse Projects permissions.",
          });
        }
        return;
      case "jira.actions":
        try {
          await post({
            type: "jira.actions",
            issueKey: request.issueKey,
            actions: await jiraService.getIssueActions(request.issueKey),
          });
        } catch {
          await post({
            type: "jira.viewer.error",
            issueKey: request.issueKey,
            target: "actions",
            message:
              "Could not load assignees or workflow actions. Check Jira permissions.",
          });
        }
        return;
      case "jira.assign":
      case "jira.transition": {
        if (pendingJiraActions.has(request.issueKey)) return;
        pendingJiraActions.add(request.issueKey);
        try {
          const actions = await jiraService.getIssueActions(request.issueKey);
          const assignee =
            request.type === "jira.assign" && request.assigneeId !== null
              ? actions.users.find((user) => user.id === request.assigneeId)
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
            await post({
              type: "jira.action.result",
              issueKey: request.issueKey,
              message: "Jira update cancelled.",
            });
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
            await post({
              type: "jira.action.result",
              issueKey: request.issueKey,
              message:
                "Jira rejected the update. Check issue permissions and current workflow state before retrying.",
            });
            return;
          }
          try {
            await post({
              type: "jira.actions",
              issueKey: request.issueKey,
              actions: await jiraService.getIssueActions(request.issueKey),
            });
            await sendJira();
            await sendHome(true);
          } catch {
            // The confirmed mutation succeeded; the reader refresh remains manual.
          }
          await post({
            type: "jira.action.result",
            issueKey: request.issueKey,
            issue,
            message:
              request.type === "jira.assign"
                ? "Assignee updated."
                : "Status updated.",
          });
        } catch {
          await post({
            type: "jira.action.result",
            issueKey: request.issueKey,
            message:
              "This Jira action is unavailable. Refresh the issue and check permissions.",
          });
        } finally {
          pendingJiraActions.delete(request.issueKey);
        }
        return;
      }
      case "jira.comments":
        try {
          await post({
            type: "jira.comments",
            issueKey: request.issueKey,
            startAt: request.startAt,
            page: await jiraService.getComments(
              request.issueKey,
              request.startAt,
            ),
          });
        } catch {
          await post({
            type: "jira.viewer.error",
            issueKey: request.issueKey,
            target: "comments",
            message:
              "Could not load comments. Check the connection and issue permissions.",
          });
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
            await post({
              type: "jira.comment.result",
              issueKey: request.issueKey,
              message: "Posting cancelled.",
            });
            return;
          }
          try {
            await post({
              type: "jira.comment.result",
              issueKey: request.issueKey,
              comment: await jiraService.addComment(
                request.issueKey,
                request.body,
              ),
            });
          } catch {
            await post({
              type: "jira.comment.result",
              issueKey: request.issueKey,
              message:
                "Could not confirm posting. Check the Jira thread before retrying, and verify Add Comments permissions.",
            });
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
        await post({
          type: "jira.state",
          state: await jiraService.search(request.query),
        });
        return;
      case "jira.filters":
        try {
          await post({
            type: "jira.filters",
            filters: await jiraService.getSavedFilters(),
          });
        } catch (error) {
          await post({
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
          });
        }
        return;
      case "jira.preset":
        await post({
          type: "jira.state",
          state: await jiraService.search(jiraQuickFilters[request.preset]),
        });
        return;
      case "jira.local.create":
        await jiraService.createLocalCard(request.summary, request.status);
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
    }
  }
  return handle;
}
