import * as vscode from "vscode";
import { LocalDatabase } from "../infrastructure/database/localDatabase";

export async function selectDatabaseRestoreSnapshot(
  databasePath: string,
): Promise<string | undefined> {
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
}

export async function openOrRecoverDatabase(
  databasePath: string,
): Promise<LocalDatabase | undefined> {
  try {
    return await LocalDatabase.open(databasePath);
  } catch (error) {
    const action = await vscode.window.showErrorMessage(
      "Work Deck could not open its database. The existing file has not been replaced. You can select a validated local snapshot to recover your data.",
      "Restore snapshot",
    );
    if (!action) throw error;
    const selected = await selectDatabaseRestoreSnapshot(databasePath);
    if (!selected) throw error;
    try {
      await LocalDatabase.restoreFile(databasePath, selected);
      await vscode.commands.executeCommand("workbench.action.reloadWindow");
      return undefined;
    } catch {
      await vscode.window.showErrorMessage(
        "Snapshot recovery failed. The current database is retained if validation failed. Check file permissions, available disk space and snapshot compatibility.",
      );
      throw error;
    }
  }
}
