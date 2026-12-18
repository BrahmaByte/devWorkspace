import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { GitBranchService } from "../../src/application/services/gitBranchService";
import {
  NodeGitRunner,
  isTrustedProject,
  gitEnvironment,
} from "../../src/infrastructure/git/nodeGitRunner";

void it("fetches the configured upstream and counts only incoming commits without pulling", async () => {
  const root = mkdtempSync(join(tmpdir(), "work deck git-"));
  const remote = join(root, "remote"),
    local = join(root, "local");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgSign=false",
        ...args,
      ],
      { cwd, encoding: "utf8" },
    ).trim();
  try {
    git(root, "init", "-q", "-b", "main", remote);
    git(remote, "commit", "-q", "--allow-empty", "-m", "base");
    git(root, "clone", "-q", "-o", "team", remote, local);
    git(local, "branch", "-m", "personal");
    const service = new GitBranchService(new NodeGitRunner());
    assert.equal(await service.upstream(local, "personal"), 0);
    git(remote, "commit", "-q", "--allow-empty", "-m", "one");
    git(remote, "commit", "-q", "--allow-empty", "-m", "two");
    git(local, "commit", "-q", "--allow-empty", "-m", "local");
    const head = git(local, "rev-parse", "HEAD");
    writeFileSync(join(local, "draft"), "unsaved");
    assert.equal(await service.upstream(local, "personal", true), 2);
    assert.equal(git(local, "rev-parse", "HEAD"), head);
    assert.equal(readFileSync(join(local, "draft"), "utf8"), "unsaved");
    git(local, "remote", "set-url", "team", join(root, "missing"));
    assert.equal(await service.upstream(local, "personal", true), "failed");
    git(local, "branch", "--unset-upstream");
    assert.equal(await service.upstream(local, "personal", true), "untracked");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

void it("only trusts an open repository root and never inherits trust from a sibling or parent", async () => {
  const root = mkdtempSync(join(tmpdir(), "trusted-project-"));
  try {
    execFileSync("git", ["init", "-q", root]);
    const child = mkdtempSync(join(root, "child-"));
    assert.equal(await isTrustedProject(root, [root]), true);
    assert.equal(await isTrustedProject(root, []), false);
    assert.equal(await isTrustedProject(root, [child]), false);
    assert.equal(await isTrustedProject(child, [child]), false);
    assert.equal(
      await new NodeGitRunner().fetchUpstream(child, "main"),
      "failed",
    );
    const selected = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: root,
      encoding: "utf8",
      env: gitEnvironment({
        ...process.env,
        GIT_DIR: join(child, ".git"),
        GIT_WORK_TREE: child,
      }),
    });
    assert.equal(realpathSync(selected.trim()), realpathSync(root));
    execFileSync("git", ["init", "-q", child]);
    assert.equal(await isTrustedProject(child, [root]), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

void it("leaves SSH selection to Git while suppressing interactive prompts", () => {
  assert.equal(gitEnvironment({}).GIT_SSH_COMMAND, undefined);
  const env = gitEnvironment({
    GIT_SSH_COMMAND: "ssh -i custom",
    GIT_SSH: "wrapper",
  });
  assert.equal(env.GIT_SSH_COMMAND, "ssh -i custom");
  assert.equal(env.GIT_SSH, "wrapper");
  assert.equal(env.GIT_TERMINAL_PROMPT, "0");
  assert.equal(env.SSH_ASKPASS_REQUIRE, "never");
});
