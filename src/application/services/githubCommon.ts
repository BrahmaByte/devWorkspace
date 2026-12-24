export const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
export class GitHubError extends Error {
  public constructor(
    message: string,
    public readonly status = 0,
  ) {
    super(message);
  }
}
