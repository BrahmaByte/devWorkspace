import { realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type {
  GitRunner,
  UpstreamStatus,
} from "../../application/services/gitBranchService";

const run = promisify(execFile);

async function git(
  cwd: string,
  args: string[],
  timeout = 3000,
): Promise<string> {
  const { stdout } = await run("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 65536,
    timeout,
    windowsHide: true,
    env: gitEnvironment(process.env),
  });
  return stdout.trim();
}

export class NodeGitRunner implements GitRunner {
  public branch(cwd: string): Promise<string> {
    return git(cwd, ["branch", "--show-current"]);
  }

  public async fetchUpstream(
    cwd: string,
    branch: string,
  ): Promise<UpstreamStatus> {
    const root = await git(cwd, ["rev-parse", "--show-toplevel"]);
    if (!root || !(await sameDirectory(root, cwd))) return "failed";
    // Resolve the tracked branch even when its name differs from the local one.
    const local = "refs/heads/" + branch;
    const refs = await git(cwd, [
      "for-each-ref",
      "--format=%(refname)%09%(upstream:remotename)%09%(upstream:remoteref)%09%(upstream)",
      "--",
      local,
    ]);
    const [, remote, source, target] =
      refs
        .split("\n")
        .find((row) => row.startsWith(local + "\t"))
        ?.split("\t") ?? [];
    if (!remote || !source || !target) return "untracked";
    if (remote !== ".") {
      if (
        !source.startsWith("refs/heads/") ||
        !target.startsWith("refs/remotes/")
      )
        return "failed";
      // Only update this remote-tracking ref. Do not touch FETCH_HEAD, tags or submodules.
      await git(
        cwd,
        [
          "-c",
          "credential.interactive=false",
          "-c",
          "fetch.prune=false",
          "fetch",
          "--quiet",
          "--no-tags",
          "--no-prune",
          "--no-recurse-submodules",
          "--no-auto-maintenance",
          "--no-write-fetch-head",
          "--refmap=",
          "--",
          remote,
          "+" + source + ":" + target,
        ],
        15000,
      );
    }
    if ((await this.branch(cwd)) !== branch) return "failed";
    const count = Number(
      await git(cwd, ["rev-list", "--count", local + ".." + target, "--"]),
    );
    return Number.isSafeInteger(count) && count >= 0 ? count : "failed";
  }
}

// Windows may return both an 8.3 alias and a full path for the same directory.
async function sameDirectory(left: string, right: string): Promise<boolean> {
  const [a, b] = await Promise.all([
    stat(left, { bigint: true }),
    stat(right, { bigint: true }),
  ]);
  if (!a.isDirectory() || !b.isDirectory()) return false;
  if (a.ino === 0n || b.ino === 0n)
    return (await realpath(left)) === (await realpath(right));
  return a.dev === b.dev && a.ino === b.ino;
}

export async function isTrustedProject(
  project: string,
  trustedRoots: readonly string[],
): Promise<boolean> {
  try {
    const path = await realpath(project);
    const matches = await Promise.all(
      trustedRoots.map((root) => sameDirectory(path, root).catch(() => false)),
    );
    if (!matches.includes(true)) return false;
    // Prevent Git discovering an unrelated repository above the trusted folder.
    const metadata = await stat(join(path, ".git"));
    return metadata.isFile() || metadata.isDirectory();
  } catch {
    return false;
  }
}

export function gitEnvironment(
  environment: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  // A VS Code process launched from a Git hook can inherit a different repository.
  const clean = { ...environment };
  for (const key of Object.keys(clean)) {
    if (
      /^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|SHALLOW_FILE|GRAFT_FILE|NAMESPACE|PREFIX|IMPLICIT_WORK_TREE|CONFIG|CONFIG_PARAMETERS|CONFIG_COUNT|CONFIG_(KEY|VALUE)_\d+)$/iu.test(
        key,
      )
    )
      delete clean[key];
  }
  return {
    ...clean,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "",
    SSH_ASKPASS: "",
    GCM_INTERACTIVE: "Never",
    SSH_ASKPASS_REQUIRE: "never",
    GIT_ALLOW_PROTOCOL:
      environment.GIT_ALLOW_PROTOCOL ?? "https:http:ssh:git:file",
  };
}
