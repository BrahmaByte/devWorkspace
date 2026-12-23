import * as vscode from "vscode";

import type { NoteService } from "../../application/services/noteService";
import { DatabaseWriteConflict } from "../../infrastructure/database/localDatabase";
import type {
  ExtensionResponse,
  WebviewRequest,
} from "../../webview/protocol/messages";

interface NotesRequestServices {
  noteService: Pick<
    NoteService,
    | "createNote"
    | "updateNote"
    | "deleteNote"
    | "createStickyNote"
    | "updateStickyNote"
    | "deleteStickyNote"
  >;
  getUpdatedAt: (id: string) => string;
  post: (response: ExtensionResponse) => Thenable<boolean>;
  sendNotes: (query?: string) => Thenable<boolean>;
  sendHome: () => Promise<boolean>;
}

export async function handleNotesRequest(
  request: Extract<
    WebviewRequest,
    { type: `notes.${string}` | `sticky.${string}` }
  >,
  {
    noteService,
    getUpdatedAt,
    post,
    sendNotes,
    sendHome,
  }: NotesRequestServices,
): Promise<void> {
  switch (request.type) {
    case "notes.refresh":
      await sendNotes(request.query);
      return;
    case "notes.create": {
      let id: string;
      try {
        id = await noteService.createNote(request.title, request.content);
      } catch (error) {
        await post({
          type: "notes.createFailed",
          requestId: request.requestId,
        });
        if (error instanceof DatabaseWriteConflict)
          await vscode.window.showErrorMessage(error.message);
        return;
      }
      await post({
        type: "notes.created",
        requestId: request.requestId,
        id,
        updatedAt: getUpdatedAt(id),
      });
      break;
    }
    case "notes.update": {
      const saved = await noteService.updateNote(
        request.id,
        request.title,
        request.content,
        request.expected,
      );
      await post({
        type: "notes.saved",
        originalId: request.id,
        ...saved,
      });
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
  }
  await sendNotes();
  await sendHome();
}
