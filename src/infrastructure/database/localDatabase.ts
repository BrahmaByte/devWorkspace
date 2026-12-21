import {
  mkdir,
  readFile,
  open,
  rename,
  unlink,
  readdir,
  lstat,
  rmdir,
} from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { dirname, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";

import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";

import { knownMigrations, migrations } from "./migrations";

export type SqlParameter = string | number | Uint8Array | null;
export type SqlValue = string | number | Uint8Array | null;

let sqliteRuntime: Promise<SqlJsStatic> | undefined;
const MAX_DATABASE_BYTES = 128 * 1024 * 1024;
const SNAPSHOT_LIMIT = 10;
const SNAPSHOT_NAME =
  /^snapshot-\d{13}-(automatic|manual|migration|before-restore)-[a-f0-9-]{36}\.sqlite$/u;
const MIGRATION_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  applied_at TEXT NOT NULL
);`;
const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

// SQLite stores PRAGMA user_version at byte 60 in the file header.
// Schema versions live in schema_migrations, leaving this field for restores.
function restoreGeneration(bytes: Uint8Array | undefined): number {
  return bytes && bytes.length >= 64
    ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
        60,
      )
    : 0;
}

export class DatabaseWriteConflict extends Error {}

async function removeDeadLockOwner(lock: string): Promise<void> {
  const entries = await readdir(lock).catch(() => []);
  if (entries.length !== 1) return;
  const owner = entries[0]!;
  const pid = Number(/^owner-(\d+)-[a-f0-9-]{36}$/u.exec(owner)?.[1]);
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 0x7fffffff) return;
  try {
    process.kill(pid, 0);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") return;
  }
  // Only the contender that removes this exact owner may remove the directory.
  if (
    await unlink(join(lock, owner)).then(
      () => true,
      () => false,
    )
  )
    await rmdir(lock);
}

async function withWriteLock<T>(
  path: string,
  operation: () => Promise<T>,
): Promise<T> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const lock = path + ".lock";
  const owner = join(lock, `owner-${process.pid}-${randomUUID()}`);
  const deadline = Date.now() + 10_000;
  let backoff = 20;
  for (;;) {
    try {
      await mkdir(lock, { mode: 0o700 });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      await removeDeadLockOwner(lock);
      if (Date.now() >= deadline)
        throw new DatabaseWriteConflict(
          "Work Deck database is locked. Close other windows and retry.",
        );
      await delay(backoff + Math.random() * 20);
      backoff = Math.min(backoff * 2, 200);
    }
  }
  try {
    await (await open(owner, "wx", 0o600)).close();
  } catch (error) {
    await rmdir(lock).catch(() => undefined);
    throw error;
  }
  try {
    return await operation();
  } finally {
    await unlink(owner);
    await rmdir(lock);
  }
}

async function atomicWrite(path: string, bytes: Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    const handle = await open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch((error: unknown) => {
      if (!(
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      ))
        throw error;
    });
  }
}

async function readDatabaseFile(path: string): Promise<Uint8Array | undefined> {
  try {
    const info = await lstat(path);
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.size > MAX_DATABASE_BYTES
    )
      throw new Error("Database must be a regular file no larger than 128 MB.");
    return await readFile(path);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    )
      return undefined;
    throw error;
  }
}

export interface DatabaseSnapshot {
  readonly name: string;
  readonly createdAt: number;
  readonly kind: string;
}

function loadSqlite(): Promise<SqlJsStatic> {
  sqliteRuntime ??= initSqlJs({
    locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
  });
  return sqliteRuntime;
}

export class DatabaseInitializationError extends Error {
  public constructor() {
    super("Work Deck could not initialize its local database.");
    this.name = "DatabaseInitializationError";
  }
}

export class LocalDatabase {
  private writes: Promise<void> = Promise.resolve();
  private restoring = false;
  private revision: string | undefined;
  public get currentRevision(): string | undefined {
    return this.revision;
  }
  private stale = false;
  private generation = 0;
  private lastAutomaticSnapshot = 0;
  private constructor(
    private readonly filePath: string,
    private database: Database,
  ) {}

  public static async open(filePath: string): Promise<LocalDatabase> {
    return withWriteLock(filePath, () => this.openLocked(filePath));
  }

  private static async openLocked(filePath: string): Promise<LocalDatabase> {
    let localDatabase: LocalDatabase | undefined;
    try {
      const SQL = await loadSqlite();
      const bytes = await readDatabaseFile(filePath);
      localDatabase = new LocalDatabase(
        filePath,
        bytes === undefined ? new SQL.Database() : await this.validate(bytes),
      );
      localDatabase.generation = restoreGeneration(bytes);
      localDatabase.revision = bytes && digest(bytes);
      localDatabase.database.run("PRAGMA foreign_keys = ON;");
      const snapshots = await this.listSnapshots(filePath);
      localDatabase.lastAutomaticSnapshot =
        snapshots.find((snapshot) => snapshot.kind === "automatic")
          ?.createdAt ?? 0;
      if (
        bytes &&
        Number(
          localDatabase.getScalar(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migrations;",
          ),
        ) < migrations.length
      )
        await this.saveSnapshot(filePath, bytes, "migration");
      if (localDatabase.applyMigrations()) {
        const migrated = localDatabase.database.export();
        localDatabase.database.run("PRAGMA foreign_keys = ON;");
        await localDatabase.saveLocked(migrated, bytes);
      }
      return localDatabase;
    } catch {
      localDatabase?.close();
      throw new DatabaseInitializationError();
    }
  }

  public run(sql: string, parameters: readonly SqlParameter[] = []): void {
    this.ensureWritable();
    this.database.run(sql, [...parameters]);
  }

  public transaction(operation: () => void): void {
    this.run("BEGIN;");
    try {
      operation();
      this.run("COMMIT;");
    } catch (error) {
      this.run("ROLLBACK;");
      throw error;
    }
  }

  public getScalar(
    sql: string,
    parameters: readonly SqlParameter[] = [],
  ): unknown {
    this.ensureWritable();
    const statement = this.database.prepare(sql, [...parameters]);
    try {
      return statement.step() ? statement.get()[0] : undefined;
    } finally {
      statement.free();
    }
  }

  public query(
    sql: string,
    parameters: readonly SqlParameter[] = [],
  ): readonly Readonly<Record<string, SqlValue>>[] {
    this.ensureWritable();
    const statement = this.database.prepare(sql, [...parameters]);
    try {
      const rows: Array<Readonly<Record<string, SqlValue>>> = [];
      while (statement.step()) rows.push(statement.getAsObject());
      return rows;
    } finally {
      statement.free();
    }
  }

  public getTableNames(): readonly string[] {
    const result = this.database.exec(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;",
    )[0];
    return result === undefined
      ? []
      : result.values.map(([name]) => String(name));
  }

  public getConnectionColumnNames(
    table: "jira_connections" | "confluence_connections",
  ): readonly string[] {
    const result = this.database.exec(`PRAGMA table_info(${table});`)[0];
    return result === undefined
      ? []
      : result.values.map((row) => String(row[1]));
  }

  public async persist(): Promise<void> {
    this.ensureWritable();
    const bytes = this.database.export();
    this.database.run("PRAGMA foreign_keys = ON;");
    await this.enqueue(() =>
      withWriteLock(this.filePath, async () => {
        const previous = await readDatabaseFile(this.filePath);
        if ((previous && digest(previous)) !== this.revision) {
          this.stale = true;
          this.ensureWritable();
        }
        await this.saveLocked(bytes, previous);
      }),
    );
  }

  private checkGeneration(bytes: Uint8Array): void {
    if (restoreGeneration(bytes) !== this.generation) {
      this.stale = true;
      throw new DatabaseWriteConflict(
        "Work Deck was restored in another window. Reload VS Code before saving again.",
      );
    }
  }

  public refresh(): Promise<boolean> {
    return this.enqueue(() =>
      withWriteLock(this.filePath, async () => {
        this.ensureWritable();
        const disk = await readDatabaseFile(this.filePath);
        if (!disk)
          throw new DatabaseWriteConflict("Work Deck database is missing.");
        this.checkGeneration(disk);
        const revision = digest(disk);
        if (revision === this.revision) return false;
        const latest = await LocalDatabase.validate(disk);
        latest.run("PRAGMA foreign_keys = ON;");
        const previous = this.database;
        this.database = latest;
        this.revision = revision;
        previous.close();
        return true;
      }),
    );
  }

  public write(mutate: () => void): Promise<void> {
    return this.enqueue(() =>
      withWriteLock(this.filePath, async () => {
        this.ensureWritable();
        // Read under the same lock as the commit so the callback runs exactly once.
        const disk = await readDatabaseFile(this.filePath);
        if (!disk)
          throw new DatabaseWriteConflict("Work Deck database is missing.");
        const previous = this.database;
        this.checkGeneration(disk);
        const candidate = await this.currentCopy(disk);
        // Readers keep the previous copy until the candidate reaches disk.
        try {
          candidate.run("PRAGMA foreign_keys = ON;");
          this.database = candidate;
          let bytes: Uint8Array;
          try {
            mutate();
            bytes = candidate.export();
            candidate.run("PRAGMA foreign_keys = ON;");
          } finally {
            this.database = previous;
          }
          await this.saveLocked(bytes, disk);
        } catch (error) {
          candidate.close();
          throw error;
        }
        this.database = candidate;
        previous.close();
      }),
    );
  }

  private async currentCopy(disk: Uint8Array): Promise<Database> {
    if (digest(disk) !== this.revision) return LocalDatabase.validate(disk);
    const SQL = await loadSqlite();
    const bytes = this.database.export();
    this.database.run("PRAGMA foreign_keys = ON;");
    return new SQL.Database(bytes);
  }

  private async saveLocked(
    bytes: Uint8Array,
    previous: Uint8Array | undefined,
  ): Promise<void> {
    if (bytes.byteLength > MAX_DATABASE_BYTES)
      throw new Error("Database exceeds the supported size limit.");
    const nextRevision = digest(bytes);
    if (previous && digest(previous) === nextRevision) {
      this.revision = nextRevision;
      return;
    }
    if (previous && Date.now() - this.lastAutomaticSnapshot >= 3_600_000) {
      await LocalDatabase.saveSnapshot(this.filePath, previous, "automatic");
      this.lastAutomaticSnapshot = Date.now();
    }
    await atomicWrite(this.filePath, bytes);
    this.revision = nextRevision;
  }

  public async createSnapshot(): Promise<string> {
    this.ensureWritable();
    return this.enqueue(() =>
      withWriteLock(this.filePath, async () => {
        const previous = await readDatabaseFile(this.filePath);
        if (!previous)
          throw new DatabaseWriteConflict("Work Deck database is missing.");
        this.checkGeneration(previous);
        if (digest(previous) !== this.revision) {
          const latest = await LocalDatabase.validate(previous);
          latest.close();
          return LocalDatabase.saveSnapshot(this.filePath, previous, "manual");
        }
        const bytes = this.database.export();
        this.database.run("PRAGMA foreign_keys = ON;");
        return LocalDatabase.saveSnapshot(this.filePath, bytes, "manual");
      }),
    );
  }

  public snapshots(): Promise<readonly DatabaseSnapshot[]> {
    return LocalDatabase.listSnapshots(this.filePath);
  }

  public async restoreSnapshot(name: string): Promise<void> {
    this.ensureWritable();
    this.restoring = true;
    try {
      await this.enqueue(() =>
        LocalDatabase.restoreFile(this.filePath, name, this.generation),
      );
    } catch (error) {
      this.restoring = false;
      throw error;
    }
    // Existing repositories must never write old in-memory data after replacement.
  }

  public static async listSnapshots(
    filePath: string,
  ): Promise<readonly DatabaseSnapshot[]> {
    const directory = join(dirname(filePath), "snapshots");
    try {
      const info = await lstat(directory);
      if (!info.isDirectory() || info.isSymbolicLink())
        throw new Error("Invalid snapshot directory.");
      const snapshots: DatabaseSnapshot[] = [];
      for (const name of await readdir(directory)) {
        if (!SNAPSHOT_NAME.test(name)) continue;
        const info = await lstat(join(directory, name));
        if (info.isFile() && !info.isSymbolicLink())
          snapshots.push({
            name,
            createdAt: Number(name.split("-")[1]),
            kind:
              name.split("-")[2] === "before"
                ? "before-restore"
                : name.split("-")[2]!,
          });
      }
      return snapshots.sort(
        (a, b) => b.createdAt - a.createdAt || b.name.localeCompare(a.name),
      );
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      )
        return [];
      throw error;
    }
  }

  public static async restoreFile(
    filePath: string,
    name: string,
    expectedGeneration?: number,
  ): Promise<void> {
    if (!SNAPSHOT_NAME.test(name))
      throw new Error("Invalid snapshot selection.");
    const available = await this.listSnapshots(filePath);
    if (!available.some((snapshot) => snapshot.name === name))
      throw new Error("Snapshot not found.");
    const path = join(dirname(filePath), "snapshots", name);
    const bytes = await readDatabaseFile(path);
    const checksumInfo = await lstat(`${path}.sha256`);
    if (
      !checksumInfo.isFile() ||
      checksumInfo.isSymbolicLink() ||
      checksumInfo.size !== 64
    )
      throw new Error("Invalid snapshot checksum file.");
    const checksum = await readFile(`${path}.sha256`, "utf8");
    if (
      !bytes ||
      !/^[a-f0-9]{64}$/u.test(checksum) ||
      digest(bytes) !== checksum
    )
      throw new Error("Snapshot checksum failed.");
    const database = await this.validate(bytes);
    try {
      const candidate = new LocalDatabase(filePath, database);
      database.run("PRAGMA foreign_keys = ON;");
      candidate.applyMigrations();

      await withWriteLock(filePath, async () => {
        const previous = await readDatabaseFile(filePath);
        const generation = restoreGeneration(previous);
        if (
          expectedGeneration !== undefined &&
          generation !== expectedGeneration
        )
          throw new DatabaseWriteConflict(
            "Work Deck was restored in another window. Reload VS Code before restoring again.",
          );
        database.run(`PRAGMA user_version = ${(generation + 1) & 0x7fffffff};`);
        const restored = database.export();
        if (previous)
          await this.saveSnapshot(filePath, previous, "before-restore");
        await atomicWrite(filePath, restored);
      });
    } finally {
      database.close();
    }
  }

  private ensureWritable(): void {
    if (this.stale)
      throw new DatabaseWriteConflict(
        "The Work Deck database changed in another window. Reload VS Code before saving again.",
      );
    if (this.restoring)
      throw new Error(
        "Database restore is in progress or complete. Reload VS Code before making changes.",
      );
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.writes.then(operation);
    this.writes = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private static async saveSnapshot(
    filePath: string,
    bytes: Uint8Array,
    kind: "automatic" | "manual" | "migration" | "before-restore",
  ): Promise<string> {
    if (bytes.byteLength > MAX_DATABASE_BYTES)
      throw new Error("Database exceeds the snapshot size limit.");
    const directory = join(dirname(filePath), "snapshots");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await this.listSnapshots(filePath); // Reject redirected/symlinked snapshot directories.
    const name = `snapshot-${Date.now()}-${kind}-${randomUUID()}.sqlite`;
    await atomicWrite(join(directory, name), bytes);
    await atomicWrite(
      join(directory, `${name}.sha256`),
      Buffer.from(digest(bytes)),
    );
    const snapshots = await this.listSnapshots(filePath);
    for (const snapshot of snapshots
      .filter((snapshot) => snapshot.name !== name)
      .slice(SNAPSHOT_LIMIT - 1)) {
      await unlink(join(directory, snapshot.name));
      await unlink(join(directory, `${snapshot.name}.sha256`)).catch(
        (error: unknown) => {
          if (!(
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "ENOENT"
          ))
            throw error;
        },
      );
    }
    return name;
  }

  private static async validate(bytes: Uint8Array): Promise<Database> {
    if (
      bytes.byteLength > MAX_DATABASE_BYTES ||
      Buffer.from(bytes.subarray(0, 16)).toString("ascii") !==
        "SQLite format 3\0"
    )
      throw new Error("Invalid SQLite snapshot.");
    const SQL = await loadSqlite();
    // sql.js can mutate its backing buffer. Keep the original bytes intact
    // for revision comparisons and snapshots.
    const database = new SQL.Database(new Uint8Array(bytes));
    const reference = new SQL.Database();
    try {
      if (
        JSON.stringify(database.exec("PRAGMA integrity_check;")[0]?.values) !==
          '[["ok"]]' ||
        database.exec("PRAGMA foreign_key_check;").length
      )
        throw new Error("Database integrity check failed.");
      const history =
        database.exec(
          "SELECT version, name FROM schema_migrations ORDER BY version;",
        )[0]?.values ?? [];
      if (
        history.length > knownMigrations.length ||
        history.some(
          (row, index) =>
            row[0] !== knownMigrations[index]?.version ||
            row[1] !== knownMigrations[index]?.name,
        )
      )
        throw new Error("Unsupported database schema version.");
      reference.run(MIGRATION_TABLE);
      for (const migration of knownMigrations.slice(0, history.length))
        reference.run(migration.sql);
      const schema =
        "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name;";
      const normalized = (db: Database) =>
        db
          .exec(schema)[0]
          ?.values.map((row) =>
            row.map((value) =>
              typeof value === "string"
                ? value.replace(/\s+/gu, " ").trim()
                : value,
            ),
          );
      if (
        JSON.stringify(normalized(database)) !==
        JSON.stringify(normalized(reference))
      )
        throw new Error("Database schema is incompatible.");
      return database;
    } catch (error) {
      database.close();
      throw error;
    } finally {
      reference.close();
    }
  }

  public close(): void {
    this.database.close();
  }

  private applyMigrations(): boolean {
    this.database.run(MIGRATION_TABLE);
    const currentVersion = Number(
      this.getScalar(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations;",
      ),
    );
    for (const migration of migrations) {
      if (migration.version <= currentVersion) continue;
      this.database.run("BEGIN;");
      try {
        this.database.run(migration.sql);
        this.database.run(
          "INSERT INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?);",
          [migration.version, migration.name, new Date().toISOString()],
        );
        this.database.run("COMMIT;");
      } catch (error) {
        this.database.run("ROLLBACK;");
        throw error;
      }
    }
    return currentVersion < migrations.length;
  }
}
