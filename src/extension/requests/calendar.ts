import * as vscode from "vscode";
import { basename } from "node:path";

import type { CalendarService } from "../../application/services/calendarService";
import type { JsonCalendarService } from "../../application/services/jsonCalendarService";
import type {
  ExtensionResponse,
  RequestCorrelation,
  WebviewRequest,
} from "../../webview/protocol/messages";

interface CalendarRequestServices {
  calendarService: Pick<
    CalendarService,
    "save" | "saveType" | "delete" | "deleteType" | "getPlannerState"
  >;
  jsonCalendars: Pick<
    JsonCalendarService,
    | "add"
    | "refresh"
    | "remove"
    | "sources"
    | "event"
    | "link"
    | "meetingLink"
    | "removeHoliday"
  >;
  post: (response: ExtensionResponse) => Thenable<boolean>;
  sendHome: () => Promise<boolean>;
  sendCalendarCards: () => Promise<void>;
}

export async function handleCalendarRequest(
  request: Extract<WebviewRequest, { type: `calendar.${string}` }>,
  correlation: RequestCorrelation | undefined,
  {
    calendarService,
    jsonCalendars,
    post,
    sendHome,
    sendCalendarCards,
  }: CalendarRequestServices,
): Promise<void> {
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
            await post({
              type: "calendar.error",
              correlation,
              message: "Deletion cancelled.",
            });
            return;
          }
          if (request.type === "calendar.delete")
            await calendarService.delete(request.id);
          else await calendarService.deleteType(request.id);
        }
        await post({
          type:
            request.type === "calendar.refresh"
              ? "calendar.state"
              : "calendar.saved",
          correlation,
          state: calendarService.getPlannerState(request.year),
        });
      } catch (error) {
        await post({
          type: "calendar.error",
          correlation,
          message:
            error instanceof Error
              ? error.message
              : "Calendar operation failed. Your draft is retained.",
        });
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
        await post({
          type: "calendar.sources",
          sources: jsonCalendars.sources(),
          message: "JSON calendar updated.",
        });
        await post({
          type: "calendar.saved",
          correlation,
          state: calendarService.getPlannerState(request.year),
        });
        await sendHome();
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "JSON calendar could not be loaded.";
        await post({
          type: "calendar.sources",
          sources: jsonCalendars.sources(),
          message,
          error: true,
        });
        await post({
          type: "calendar.error",
          correlation,
          message,
        });
      }
      return;
    }
    case "calendar.json.event": {
      const entry = jsonCalendars.event(request.id);
      if (!entry) {
        await post({
          type: "calendar.error",
          correlation,
          message: "Refresh this JSON calendar to view the event.",
        });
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
        await post({
          type: "calendar.saved",
          correlation,
          state: calendarService.getPlannerState(request.year),
        });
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
  }
}
