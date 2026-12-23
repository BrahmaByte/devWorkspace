# Contributing to Work Deck

Open an issue for bugs or significant changes. Use the security reporting channel for vulnerabilities. Use synthetic data in reports and screenshots.

## Branches and reviews

- Start from current `main`. Use `feature/<name>` for features, `fix/<name>` for bugs, and `docs/<name>` for documentation. Use a fork if you lack write access.
- Open a draft pull request against `main` when work is ready for early feedback. Link the issue, describe the change, and include validation results. Keep each PR focused.
- Run `npm ci` and `npm run validate` on Node 22. For UI changes, record Chromium and Extension Development Host checks. For persisted data changes, test an upgrade from the latest release.
- Maintainers review and squash merge PRs after CI passes and review conversations are resolved. Seek independent approval when another maintainer is available. Delete merged topic branches.
- Use the labels `bug`, `enhancement`, and `documentation` for triage. Keep credentials, corporate URLs and production data out of issues, logs, and fixtures.

## Releases

1. Open a release PR against `main`. Update the version and lockfile, the matching notes in `releases/`, and the update tour. Run full validation and verify the VSIX before merging.
2. Tag the reviewed commit on `main` with `vMAJOR.MINOR.PATCH` and push that tag. The Release workflow validates, packages, and attaches the VSIX and checksum to GitHub Releases.
3. Verify the GitHub release and install the VSIX in a clean VS Code profile. Dispatch **Release** from `main` with **Publish to Marketplace** selected when publication is approved.
4. Keep released tags and assets immutable. To correct a bad release, revert or fix the change through a PR and ship a higher patch version. Test compatibility with existing databases before a rollback build.
