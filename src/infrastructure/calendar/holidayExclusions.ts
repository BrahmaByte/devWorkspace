import { mkdir, readdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";

// An empty marker per exclusion makes concurrent removals independent and idempotent.
export class HolidayExclusions {
  private readonly directory: string;
  public constructor(storage: string) {
    this.directory = join(storage, "holiday-exclusions");
  }
  public async list(): Promise<Set<string>> {
    await mkdir(this.directory, { recursive: true });
    return new Set(
      (await readdir(this.directory))
        .filter((name) => /^[a-f0-9-]{36}_[a-f0-9]{64}$/iu.test(name))
        .map((name) => name.replace("_", ":")),
    );
  }
  public async removeSource(sourceId: string): Promise<void> {
    for (const id of await this.list()) {
      if (id.startsWith(sourceId + ":"))
        await rm(join(this.directory, id.replace(":", "_")), { force: true });
    }
  }
  public async add(id: string): Promise<void> {
    if (!/^[a-f0-9-]{36}:[a-f0-9]{64}$/iu.test(id))
      throw new Error("Invalid holiday ID");
    await mkdir(this.directory, { recursive: true });
    await writeFile(join(this.directory, id.replace(":", "_")), "");
  }
}
