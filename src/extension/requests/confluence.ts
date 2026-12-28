import * as vscode from "vscode";
import { isAtlassianCloud } from "../../application/services/atlassianAuth";
import type {
  ExtensionResponse,
  WebviewRequest,
} from "../../webview/protocol/messages";
import type { ConfluenceService } from "../../application/services/confluenceService";
import type { NoteService } from "../../application/services/noteService";
import type { Note } from "../../domain/notes/models";
import { connectionErrorMessage } from "../../application/services/integrationError";

export function createConfluenceRequestHandler({
  confluenceService,
  noteService,
  getNote,
  showNotes,
  post,
}: {
  confluenceService: ConfluenceService;
  noteService: NoteService;
  getNote: (id: string) => Note;
  showNotes: () => Promise<void>;
  post: (response: ExtensionResponse) => Thenable<boolean>;
}) {
  let confluenceSearchSequence = 0;
  let connectionRefreshSequence = 0;
  let searching = false;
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
  function invalidate() {
    confluenceSearchSequence++;
    connectionRefreshSequence++;
    searching = false;
    clearConfluenceLinks();
    confluenceService.clearReaderCache();
  }

  async function refreshConnection(): Promise<void> {
    if (searching) return;
    const sequence = ++connectionRefreshSequence;
    const state = await confluenceService.refresh();
    if (sequence === connectionRefreshSequence)
      await post({ type: "confluence.state", state });
  }

  async function handle(
    request: Extract<WebviewRequest, { type: `confluence.${string}` }>,
  ): Promise<void> {
    switch (request.type) {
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
        const state = await confluenceService.connect(
          "Confluence",
          request.baseUrl,
          token,
          email,
        );
        invalidate();
        await post({ type: "confluence.state", state });
        await post({ type: "confluence.reloadDocuments" });
        return;
      }
      case "confluence.refresh":
        invalidate();
        await refreshConnection();
        return;
      case "confluence.disconnect":
        invalidate();
        await confluenceService.disconnect();
        await refreshConnection();
        return;
      case "confluence.search": {
        const sequence = ++confluenceSearchSequence;
        connectionRefreshSequence++;
        searching = true;
        try {
          const state = await confluenceService.search(request.query);
          if (sequence !== confluenceSearchSequence) return;
          await post({
            type: "confluence.state",
            state,
          });
        } catch (error) {
          if (sequence !== confluenceSearchSequence) return;
          throw error;
        } finally {
          if (sequence === confluenceSearchSequence) searching = false;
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
                request.noteId ? getNote(request.noteId) : undefined,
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
          return post({
            type: responseType,
            document,
          });
        };
        try {
          await sendDocument(
            await confluenceService.readPage(
              request.id,
              (document) => {
                void sendDocument(document);
              },
              request.noteId ? getNote(request.noteId) : undefined,
            ),
          );
        } catch (error) {
          if (view.request !== sequence) return;
          await post({
            type: "confluence.readError",
            id: request.id,
            target,
            message: connectionErrorMessage("confluence", error),
          });
        }
        return;
      }
      case "confluence.export": {
        const bookmarkNote = request.noteId
          ? getNote(request.noteId)
          : undefined;
        if (bookmarkNote)
          confluenceService.getPageUrl(request.id, bookmarkNote);
        else confluenceService.getPage(request.id);
        const pdf = "PDF";
        const context = "Compressed context (.html.gz)";
        const selected = await vscode.window.showQuickPick([pdf, context], {
          title: "Download Confluence page",
        });
        if (!selected) return;
        const extension = selected === pdf ? "pdf" : "html.gz";
        const destination = await vscode.window.showSaveDialog({
          title: "Save Confluence page",
          defaultUri: vscode.Uri.file(
            "confluence-" + request.id + "." + extension,
          ),
          filters:
            selected === pdf ? { PDF: ["pdf"] } : { "Compressed HTML": ["gz"] },
        });
        if (!destination) return;
        let page: Awaited<ReturnType<ConfluenceService["readPage"]>>;
        try {
          page = await confluenceService.readPage(
            request.id,
            undefined,
            bookmarkNote,
          );
        } catch (error) {
          void vscode.window.showErrorMessage(
            connectionErrorMessage("confluence", error),
          );
          return;
        }
        try {
          const { exportConfluencePage } =
            await import("../../infrastructure/confluence/exportPage.js");
          const bytes = await exportConfluencePage(
            page,
            selected === pdf ? "pdf" : "context",
          );
          await vscode.workspace.fs.writeFile(destination, bytes);
          void vscode.window.showInformationMessage("Confluence page saved.");
        } catch {
          void vscode.window.showErrorMessage(
            "Work Deck could not export the Confluence page. Check that the destination is writable.",
          );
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

        await post({
          type: "confluence.bookmarked",
          noteId,
        });
        await showNotes();
        return;
      }
    }
  }
  return { handle, invalidate, refreshConnection };
}
