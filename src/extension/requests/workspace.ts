import * as vscode from "vscode";
import { basename } from "node:path";
import { SelectedPathAuthorizer } from "../../application/services/pathAuthorizationService";
import type { WorkspaceService } from "../../application/services/workspaceService";
import type { CommandExecutionService } from "../../application/services/commandExecutionService";
import type { WorkspaceRepository } from "../../infrastructure/database/workspaceRepository";
import type { VscodeProjectWorkspaceGateway } from "../../infrastructure/vscode/vscodeProjectWorkspaceGateway";
import type { PlatformService } from "../../platform/platformService";
import type {
  ExtensionResponse,
  WebviewRequest,
} from "../../webview/protocol/messages";

export function createWorkspaceRequestHandler({
  workspaceService,
  workspaceRepository,
  commandExecutionService,
  projectWorkspace,
  platform,
  sendWorkspace,
  sendIdeState,
  sendHome,
  post,
  isWorkspaceActive,
}: {
  workspaceService: Pick<
    WorkspaceService,
    | "createProject"
    | "updateProject"
    | "deleteProject"
    | "createCommand"
    | "deleteCommand"
  >;
  workspaceRepository: WorkspaceRepository;
  commandExecutionService: CommandExecutionService;
  projectWorkspace: VscodeProjectWorkspaceGateway;
  platform: PlatformService;
  sendWorkspace: (force?: boolean | string) => Promise<boolean>;
  sendIdeState: () => Thenable<boolean>;
  sendHome: () => Promise<boolean>;
  post: (response: ExtensionResponse) => Thenable<boolean>;
  isWorkspaceActive: () => boolean;
}) {
  let selectedCommandPath: string | undefined;
  const selectedProjectPaths = new SelectedPathAuthorizer();
  return async function handleWorkspaceRequest(
    request: Extract<
      WebviewRequest,
      {
        type:
          | `workspace.${string}`
          | `ide.${string}`
          | `projects.${string}`
          | `commands.${string}`;
      }
    >,
  ): Promise<void> {
    switch (request.type) {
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
          await post({
            type: "projects.pathSelected",
            localPath: folder.fsPath,
            name: basename(folder.fsPath),
          });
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
          await post({
            type: "commands.pathSelected",
            localPath: folder.fsPath,
          });
        }
        return;
      }
      case "projects.create":
        if (!selectedProjectPaths.consume(request.localPath))
          throw new Error("Project path was not selected by the user.");
        await workspaceService.createProject(request.name, request.localPath);
        break;
      case "projects.update":
        if (!request.id) throw new Error("Project was not found.");
        if (
          workspaceRepository.getProject(request.id)?.localPath !==
            request.localPath &&
          !selectedProjectPaths.consume(request.localPath)
        )
          throw new Error("Project path was not selected by the user.");
        await workspaceService.updateProject(
          request.id,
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
        if (isWorkspaceActive() && vscode.workspace.isTrusted)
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
    }
    await sendWorkspace();
    await sendHome();
  };
}
