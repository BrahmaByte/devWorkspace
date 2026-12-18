import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";

import { NoteService } from "../../src/application/services/noteService";
import { getDatabasePath } from "../../src/infrastructure/database/location";
import { LocalDatabase } from "../../src/infrastructure/database/localDatabase";
import { NoteRepository } from "../../src/infrastructure/database/noteRepository";

const directories: string[] = [];

async function openNotes() {
  const directory = await mkdtemp(join(tmpdir(), "devworkspace-notes-"));
  directories.push(directory);
  const filePath = getDatabasePath(directory);
  const database = await LocalDatabase.open(filePath);
  return {
    database,
    filePath,
    service: new NoteService(new NoteRepository(database)),
  };
}

void afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

void describe("local notes", () => {
  void it("retains legacy pin and archive flags when editing and reopening notes", async () => {
    const { database, filePath, service } = await openNotes();
    const id = await service.createNote("Legacy", "Content");
    database.run("UPDATE notes SET is_pinned=1,is_archived=1 WHERE id=?;", [
      id,
    ]);
    await service.updateNote(id, "Legacy updated", "New content");
    database.close();
    const restored = await LocalDatabase.open(filePath);
    const note = new NoteService(new NoteRepository(restored)).getState()
      .notes[0];
    assert.equal(note?.isPinned, true);
    assert.equal(note?.isArchived, true);
    assert.equal(note?.content, "New content");
    restored.close();
  });
  void it("creates, searches, edits, and deletes notes", async () => {
    const { database, service } = await openNotes();
    const createdId = await service.createNote(
      "Release plan",
      "Ship the local workspace",
    );
    assert.match(createdId, /^[0-9a-f-]{36}$/u);
    await service.createNote("Other", "Unrelated");
    const found = service.getState("workspace").notes;
    assert.equal(found.length, 1);
    const note = found[0];
    assert.ok(note);
    await service.updateNote(note.id, "Updated plan", "Workspace ready");
    const updated = service.getState("Updated").notes[0];
    assert.equal(updated?.content, "Workspace ready");

    await service.deleteNote(note.id);
    assert.equal(service.getState("Updated").notes.length, 0);
    database.close();
  });

  void it("persists large plain-text notes and sticky notes across restart", async () => {
    const { database, filePath, service } = await openNotes();
    const payload = `<img src=x onerror=alert(1)>${"x".repeat(100_000)}`;
    await service.createNote("<script>alert(1)</script>", payload);
    await service.createStickyNote("Do not render <b>HTML</b>", "pink", 2);
    database.close();

    const reopened = await LocalDatabase.open(filePath);
    const restored = new NoteService(new NoteRepository(reopened)).getState();
    assert.equal(restored.notes[0]?.content, payload);
    assert.equal(restored.notes[0]?.title, "<script>alert(1)</script>");
    assert.equal(restored.stickyNotes[0]?.color, "pink");
    reopened.close();
  });

  void it("treats SQL wildcard characters as literal search text", async () => {
    const { database, service } = await openNotes();
    await service.createNote("100% done", "literal_under_score");
    await service.createNote("Other", "anything");
    assert.equal(service.getState("%").notes.length, 1);
    assert.equal(service.getState("_").notes.length, 1);
    database.close();
  });
});

void it("keeps both edits across refresh, rejects stale deletes and allows editing the copy", async () => {
  const { database, filePath, service } = await openNotes();
  const id = await service.createNote("Original", "base");
  const peer = await LocalDatabase.open(filePath);
  const other = new NoteService(new NoteRepository(peer));
  const original = other.getState().notes[0]!;
  await service.updateNote(id, "Original", "first");
  assert.equal(await peer.refresh(), true);
  assert.equal(await peer.refresh(), false);
  assert.equal(other.getState().notes[0]?.content, "first");
  await assert.rejects(
    other.deleteNote(id, original.updatedAt),
    /changed in another window/u,
  );
  const saved = await other.updateNote(
    id,
    "Local",
    "second",
    original.updatedAt,
  );
  assert.notEqual(saved.id, id);
  await other.updateNote(saved.id, "Local", "continued", saved.updatedAt);
  peer.close();
  database.close();
  const reopened = await LocalDatabase.open(filePath);
  const notes = new NoteRepository(reopened);
  assert.equal(notes.list().length, 2);
  assert.equal(notes.get(id).content, "first");
  assert.equal(notes.get(saved.id).content, "continued");
  reopened.close();
});

void it("protects concurrent sticky edits, deleted notes and same-millisecond edits", async () => {
  const { database, filePath, service } = await openNotes();
  const id = await service.createNote("Note", "base");
  await service.createStickyNote("sticky", "blue", 0);
  const peer = await LocalDatabase.open(filePath);
  const other = new NoteRepository(peer);
  const sticky = other.listStickyNotes()[0]!;
  const note = other.get(id);
  const writer = new NoteRepository(database);
  await writer.update(id, "Note", "first", note.updatedAt);
  assert.notEqual(writer.get(id).updatedAt, note.updatedAt);
  await service.updateStickyNote(sticky.id, "first", "pink", 1);
  const saved = await other.updateStickyNote(
    sticky.id,
    "second",
    "yellow",
    2,
    sticky.updatedAt,
  );
  assert.notEqual(saved.id, sticky.id);
  assert.deepEqual(
    other
      .listStickyNotes()
      .map((x) => x.content)
      .sort(),
    ["first", "second"],
  );
  await service.deleteNote(id);
  const copy = await other.update(
    id,
    "Note",
    "last",
    note.updatedAt,
    note.updatedAt,
  );
  assert.notEqual(copy.id, id);
  assert.equal(other.get(copy.id).content, "last");
  assert.throws(() => other.get(id), /not found/u);
  peer.close();
  database.close();
});
