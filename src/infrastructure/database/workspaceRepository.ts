import type {
  ConfirmationPolicy,
  EnvironmentProfile,
  Project,
  ProjectCommand,
  WorkspaceState,
} from "../../domain/workspace/models";
import type { OperatingSystem } from "../../platform/platformService";
import type { LocalDatabase, SqlValue } from "./localDatabase";

function text(row: Readonly<Record<string, SqlValue>>, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new Error("Invalid workspace data.");
  return value;
}

function optionalText(
  row: Readonly<Record<string, SqlValue>>,
  key: string,
): string | undefined {
  const value = row[key];
  if (value === null) return undefined;
  if (typeof value !== "string") throw new Error("Invalid workspace data.");
  return value;
}

export class WorkspaceRepository {
  public constructor(private readonly database: LocalDatabase) {}

  public getState(): WorkspaceState {
    return {
      projects: this.database
        .query("SELECT * FROM projects ORDER BY name;")
        .map((row): Project => ({
          id: text(row, "id"),
          name: text(row, "name"),
          localPath: text(row, "local_path"),
          createdAt: text(row, "created_at"),
          updatedAt: text(row, "updated_at"),
        })),
      commands: this.database
        .query("SELECT * FROM project_commands ORDER BY name;")
        .map((row): ProjectCommand => ({
          id: text(row, "id"),
          projectId: optionalText(row, "project_id"),
          name: text(row, "name"),
          command: text(row, "command"),
          platform: text(row, "platform") as OperatingSystem | "any",
          shell: text(row, "shell"),
          workingDirectory: optionalText(row, "working_directory"),
          confirmationPolicy: text(
            row,
            "confirmation_policy",
          ) as ConfirmationPolicy,
        })),
      environmentProfiles: this.database
        .query("SELECT * FROM environment_profiles ORDER BY name;")
        .map((row): EnvironmentProfile => ({
          id: text(row, "id"),
          projectId: optionalText(row, "project_id"),
          name: text(row, "name"),
          description: text(row, "description"),
          variableNames: JSON.parse(
            text(row, "variable_names_json"),
          ) as string[],
        })),
    };
  }

  public async createProject(project: Project): Promise<void> {
    await this.database.write(() => {
      this.database.run(
        "INSERT INTO projects(id,name,local_path,created_at,updated_at) VALUES(?,?,?,?,?);",
        [
          project.id,
          project.name,
          project.localPath,
          project.createdAt,
          project.updatedAt,
        ],
      );
    });
  }

  public async updateProject(
    id: string,
    name: string,
    localPath: string,
    now: string,
  ): Promise<void> {
    await this.database.write(() => {
      this.requireProject(id);
      this.database.run(
        "UPDATE projects SET name=?,local_path=?,updated_at=? WHERE id=?;",
        [name, localPath, now, id],
      );
    });
  }

  public async deleteProject(id: string): Promise<void> {
    await this.database.write(() => {
      this.requireProject(id);
      this.database.run("DELETE FROM projects WHERE id=?;", [id]);
    });
  }

  public getProject(id: string): Project | undefined {
    return this.getState().projects.find((project) => project.id === id);
  }
  public getCommand(id: string): ProjectCommand | undefined {
    return this.getState().commands.find((command) => command.id === id);
  }

  public async createCommand(command: ProjectCommand): Promise<void> {
    await this.database.write(() => {
      if (command.projectId) this.requireProject(command.projectId);
      this.database.run(
        "INSERT INTO project_commands(id,project_id,name,command,platform,shell,working_directory,confirmation_policy) VALUES(?,?,?,?,?,?,?,?);",
        [
          command.id,
          command.projectId ?? null,
          command.name,
          command.command,
          command.platform,
          command.shell,
          command.workingDirectory ?? null,
          command.confirmationPolicy,
        ],
      );
    });
  }
  public async deleteCommand(id: string): Promise<void> {
    await this.database.write(() => {
      if (!this.getCommand(id)) throw new Error("Command not found.");
      this.database.run("DELETE FROM project_commands WHERE id=?;", [id]);
    });
  }

  public async createEnvironment(profile: EnvironmentProfile): Promise<void> {
    await this.database.write(() => {
      if (profile.projectId) this.requireProject(profile.projectId);
      this.database.run(
        "INSERT INTO environment_profiles(id,project_id,name,description,variable_names_json) VALUES(?,?,?,?,?);",
        [
          profile.id,
          profile.projectId ?? null,
          profile.name,
          profile.description,
          JSON.stringify(profile.variableNames),
        ],
      );
    });
  }
  public async deleteEnvironment(id: string): Promise<void> {
    await this.database.write(() => {
      this.database.run("DELETE FROM environment_profiles WHERE id=?;", [id]);
    });
  }

  private requireProject(id: string): void {
    if (
      Number(
        this.database.getScalar("SELECT COUNT(*) FROM projects WHERE id=?;", [
          id,
        ]),
      ) !== 1
    )
      throw new Error("Project not found.");
  }
}
