import type {
  JiraBoardStatus,
  JiraConnection,
  JiraIssue,
  JiraLocalCard,
} from "../../domain/jira/models";
import type { LocalDatabase, SqlValue } from "./localDatabase";

const text = (row: Readonly<Record<string, SqlValue>>, key: string): string => {
  const value = row[key];
  if (typeof value !== "string") throw new Error("Invalid Jira data.");
  return value;
};

export class JiraRepository {
  public constructor(private readonly database: LocalDatabase) {}

  public getConnection(): JiraConnection | undefined {
    const row = this.database.query(
      "SELECT * FROM jira_connections ORDER BY updated_at DESC LIMIT 1;",
    )[0];
    return row
      ? {
          id: text(row, "id"),
          baseUrl: text(row, "base_url"),
          displayName: text(row, "display_name"),
          createdAt: text(row, "created_at"),
          updatedAt: text(row, "updated_at"),
        }
      : undefined;
  }

  public async saveConnection(
    connection: JiraConnection,
    clearFilter = false,
  ): Promise<void> {
    await this.database.write(() => {
      this.database.transaction(() => {
        this.database.run("DELETE FROM jira_connections WHERE id <> ?;", [
          connection.id,
        ]);
        this.database.run(
          "INSERT INTO jira_connections(id,base_url,display_name,created_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET base_url=excluded.base_url,display_name=excluded.display_name,updated_at=excluded.updated_at;",
          [
            connection.id,
            connection.baseUrl,
            connection.displayName,
            connection.createdAt,
            connection.updatedAt,
          ],
        );
        if (clearFilter) this.writeFilter("");
      });
    });
  }

  public async replaceIssues(
    connectionId: string,
    issues: readonly JiraIssue[],
    filter?: string,
  ): Promise<void> {
    await this.database.write(() => {
      this.database.transaction(() => {
        if (filter !== undefined) this.writeFilter(filter);
        this.database.run(
          "DELETE FROM jira_issue_cache WHERE connection_id=?;",
          [connectionId],
        );
        for (const issue of issues)
          this.database.run(
            "INSERT INTO jira_issue_cache(id,connection_id,external_id,issue_key,summary,status,updated_at) VALUES(?,?,?,?,?,?,?);",
            [
              randomCacheId(connectionId, issue.id),
              connectionId,
              issue.id,
              issue.key,
              issue.summary,
              issue.status,
              issue.updatedAt,
            ],
          );
      });
    });
  }

  public listIssues(connectionId: string): readonly JiraIssue[] {
    return this.database
      .query(
        "SELECT * FROM jira_issue_cache WHERE connection_id=? ORDER BY updated_at DESC;",
        [connectionId],
      )
      .map((row) => ({
        id: text(row, "external_id"),
        key: text(row, "issue_key"),
        summary: text(row, "summary"),
        status: text(row, "status"),
        updatedAt: text(row, "updated_at"),
      }));
  }

  public async deleteConnection(id: string): Promise<void> {
    await this.database.write(() => {
      this.database.transaction(() => {
        this.database.run("DELETE FROM jira_connections WHERE id=?;", [id]);
        this.writeFilter("");
      });
    });
  }

  public getFilter(): string {
    const value = this.database.getScalar(
      "SELECT jql_filter FROM jira_board_preferences WHERE id=1;",
    );
    return typeof value === "string" ? value : "";
  }

  private writeFilter(filter: string): void {
    this.database.run(
      "INSERT INTO jira_board_preferences(id,jql_filter) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET jql_filter=excluded.jql_filter;",
      [filter],
    );
  }

  public listLocalCards(): readonly JiraLocalCard[] {
    return this.database
      .query("SELECT * FROM jira_local_cards ORDER BY created_at ASC;")
      .map((row) => ({
        id: text(row, "id"),
        summary: text(row, "summary"),
        status: text(row, "status") as JiraBoardStatus,
        createdAt: text(row, "created_at"),
        updatedAt: text(row, "updated_at"),
      }));
  }

  public async saveLocalCard(card: JiraLocalCard): Promise<void> {
    await this.database.write(() => {
      this.database.run(
        "INSERT INTO jira_local_cards(id,summary,status,created_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET summary=excluded.summary,status=excluded.status,updated_at=excluded.updated_at;",
        [card.id, card.summary, card.status, card.createdAt, card.updatedAt],
      );
    });
  }

  public async deleteLocalCard(id: string): Promise<void> {
    await this.database.write(() => {
      this.database.run("DELETE FROM jira_local_cards WHERE id=?;", [id]);
    });
  }
}

function randomCacheId(connectionId: string, externalId: string): string {
  return `${connectionId}:${externalId}`;
}
