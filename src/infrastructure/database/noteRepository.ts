import { randomUUID } from "node:crypto";
import { DatabaseWriteConflict } from "./localDatabase";
import type { Note, StickyColor, StickyNote } from "../../domain/notes/models";
import type { LocalDatabase, SqlValue } from "./localDatabase";

export interface NoteWrite {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly now: string;
}

export interface StickyNoteWrite {
  readonly id: string;
  readonly content: string;
  readonly color: StickyColor;
  readonly sortOrder: number;
  readonly now: string;
}

function stringValue(
  row: Readonly<Record<string, SqlValue>>,
  key: string,
): string {
  const value = row[key];
  if (typeof value !== "string") throw new Error("Invalid local note data.");
  return value;
}

function numberValue(
  row: Readonly<Record<string, SqlValue>>,
  key: string,
): number {
  const value = row[key];
  if (typeof value !== "number") throw new Error("Invalid local note data.");
  return value;
}

function toNote(row: Readonly<Record<string, SqlValue>>): Note {
  return {
    id: stringValue(row, "id"),
    title: stringValue(row, "title"),
    content: stringValue(row, "content"),
    isPinned: numberValue(row, "is_pinned") === 1,
    isArchived: numberValue(row, "is_archived") === 1,
    createdAt: stringValue(row, "created_at"),
    updatedAt: stringValue(row, "updated_at"),
  };
}

function toStickyNote(row: Readonly<Record<string, SqlValue>>): StickyNote {
  return {
    id: stringValue(row, "id"),
    content: stringValue(row, "content"),
    color: stringValue(row, "color") as StickyColor,
    sortOrder: numberValue(row, "sort_order"),
    createdAt: stringValue(row, "created_at"),
    updatedAt: stringValue(row, "updated_at"),
  };
}

export class NoteRepository {
  public constructor(private readonly database: LocalDatabase) {}

  public get(id: string): Note {
    const row = this.database.query("SELECT * FROM notes WHERE id = ?;", [
      id,
    ])[0];
    if (!row) throw new Error("Note not found.");
    return toNote(row);
  }

  public list(query = ""): readonly Note[] {
    const normalized = query.trim();
    const rows =
      normalized.length === 0
        ? this.database.query(
            "SELECT * FROM notes ORDER BY is_pinned DESC, updated_at DESC;",
          )
        : this.database.query(
            "SELECT * FROM notes WHERE title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' ORDER BY is_pinned DESC, updated_at DESC;",
            [this.likePattern(normalized), this.likePattern(normalized)],
          );
    return rows.map(toNote);
  }

  public async create(note: NoteWrite): Promise<void> {
    await this.database.write(() => {
      this.database.run(
        "INSERT INTO notes(id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?);",
        [note.id, note.title, note.content, note.now, note.now],
      );
    });
  }

  public async update(
    id: string,
    title: string,
    content: string,
    now: string,
    expected = this.version("notes", id),
  ): Promise<{ id: string; updatedAt: string }> {
    let savedId = id;
    let updatedAt = now;
    await this.database.write(() => {
      const current = this.version("notes", id);
      if (current !== expected) {
        savedId = randomUUID();
        this.database.run(
          "INSERT INTO notes(id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?);",
          [
            savedId,
            ("Conflict copy — " + title).slice(0, 200),
            content,
            now,
            now,
          ],
        );
        return;
      }
      if (!current) throw new Error("Note not found.");
      // Two edits can share a clock tick, or come from clocks that disagree.
      if (Date.parse(now) <= Date.parse(current))
        updatedAt = new Date(Date.parse(current) + 1).toISOString();
      this.database.run(
        "UPDATE notes SET title = ?, content = ?, updated_at = ? WHERE id = ?;",
        [title, content, updatedAt, id],
      );
    });
    return { id: savedId, updatedAt };
  }

  public async delete(
    id: string,
    expected = this.version("notes", id),
  ): Promise<void> {
    await this.database.write(() => {
      const current = this.version("notes", id);
      if (current !== expected)
        throw new DatabaseWriteConflict(
          "This note changed in another window. Review the latest version before deleting.",
        );
      if (!current) throw new Error("Note not found.");
      this.database.run("DELETE FROM notes WHERE id = ?;", [id]);
    });
  }

  public listStickyNotes(): readonly StickyNote[] {
    return this.database
      .query("SELECT * FROM sticky_notes ORDER BY sort_order, updated_at DESC;")
      .map(toStickyNote);
  }

  public async createStickyNote(note: StickyNoteWrite): Promise<void> {
    await this.database.write(() => {
      this.database.run(
        "INSERT INTO sticky_notes(id, content, color, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?);",
        [note.id, note.content, note.color, note.sortOrder, note.now, note.now],
      );
    });
  }

  public async updateStickyNote(
    id: string,
    content: string,
    color: StickyColor,
    sortOrder: number,
    now: string,
    expected = this.version("sticky_notes", id),
  ): Promise<{ id: string; updatedAt: string }> {
    let savedId = id;
    let updatedAt = now;
    await this.database.write(() => {
      const current = this.version("sticky_notes", id);
      if (current !== expected) {
        savedId = randomUUID();
        this.database.run(
          "INSERT INTO sticky_notes(id, content, color, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?);",
          [savedId, content, color, sortOrder, now, now],
        );
        return;
      }
      if (!current) throw new Error("Note not found.");
      // Two edits can share a clock tick, or come from clocks that disagree.
      if (Date.parse(now) <= Date.parse(current))
        updatedAt = new Date(Date.parse(current) + 1).toISOString();
      this.database.run(
        "UPDATE sticky_notes SET content = ?, color = ?, sort_order = ?, updated_at = ? WHERE id = ?;",
        [content, color, sortOrder, updatedAt, id],
      );
    });
    return { id: savedId, updatedAt };
  }

  public async deleteStickyNote(
    id: string,
    expected = this.version("sticky_notes", id),
  ): Promise<void> {
    await this.database.write(() => {
      const current = this.version("sticky_notes", id);
      if (current !== expected)
        throw new DatabaseWriteConflict(
          "This note changed in another window. Review the latest version before deleting.",
        );
      if (!current) throw new Error("Note not found.");
      this.database.run("DELETE FROM sticky_notes WHERE id = ?;", [id]);
    });
  }

  private version(
    table: "notes" | "sticky_notes",
    id: string,
  ): string | undefined {
    const value = this.database.getScalar(
      `SELECT updated_at FROM ${table} WHERE id = ?;`,
      [id],
    );
    return typeof value === "string" ? value : undefined;
  }

  private likePattern(query: string): string {
    return `%${query.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
  }
}
