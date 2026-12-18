export type UpstreamStatus = number | "restricted" | "untracked" | "failed";
export interface GitRunner {
  fetchUpstream(cwd: string, branch: string): Promise<UpstreamStatus>;
  branch(cwd: string): Promise<string | undefined>;
}

export class GitBranchService {
  private readonly checks = new Map<
    string,
    { branch: string; expires: number; result: Promise<UpstreamStatus> }
  >();

  public upstream(
    path: string,
    branch: string,
    force = false,
  ): Promise<UpstreamStatus> {
    const previous = this.checks.get(path);
    if (
      previous?.branch === branch &&
      (previous.expires === Infinity ||
        (!force && previous.expires > Date.now()))
    )
      return previous.result;
    const check = {
      branch,
      expires: Infinity,
      result: this.runner
        .fetchUpstream(path, branch)
        .catch((): UpstreamStatus => "failed")
        .finally(() => {
          check.expires = Date.now() + 60000;
        }),
    };
    this.checks.set(path, check);
    return check.result;
  }

  public constructor(private readonly runner: GitRunner) {}

  public async getBranch(projectPath: string): Promise<string | undefined> {
    try {
      const branch = (await this.runner.branch(projectPath))?.trim();
      return branch && branch.length <= 255 ? branch : undefined;
    } catch {
      return undefined;
    }
  }
}
