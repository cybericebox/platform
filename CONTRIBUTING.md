# Contributing

`main` holds what is in production, `develop` is the integration branch, `release/X.Y` is a release line. Nobody pushes
to any of them directly (protection applies to admins too): every change is a branch and a pull request.

## The cycle

1. `mise run dev-start <name>`: creates `feature/<name>` from the fresh `develop`.
2. Work and commit in that branch. Commits are signed and their messages are plain English.
3. `mise run dev-push`: pushes the branch, opens or updates the pull request into `develop` and turns on auto-merge.
4. After the merge, `mise run dev-done` returns to `develop` and deletes the local branch.

A fix for a release line starts from the line: `mise run dev-start <name> --line X.Y`. Its pull request has no
auto-merge: a maintainer merges it by hand.

## Rules for the code

- Everything in the repository is English. Text that users see goes through the i18n messages, in Ukrainian and English.
- Never commit secrets or `.env` files.
- Each folder's `README.md` has its own rules and commands; `backend/MIGRATIONS.md` describes migrations that need care.

## The laboratory dependency

`backend/go.mod` is the only source of the laboratory version in every build. For local work against a laboratory
checkout beside the workspace, run `mise run work` in `backend/`. `[LAB=...] mise run dev-push` pins it: without
`LAB` nothing changes, `LAB=` pins the commit the checkout is on, `LAB=<commit|branch|vX.Y.Z>` pins that. A release
line accepts only a laboratory release or release candidate, and a final release only a laboratory release.

## Checks

- The required check of a pull request is `Check passed`. It runs the tests, container tests and image build of the
  parts the change touches; a change outside the part folders checks everything, documents alone check nothing.
- A pull request into a release line also needs `Line gate`: it may not touch CI or build tooling, and is at most 400
  changed lines unless a maintainer adds the label `large-fix`.
- Locally, `mise run check` runs the lint, tests and builds; image and container checks need Docker.
- A merge into `develop` publishes nothing.

## Dependency updates

Dependabot opens grouped updates weekly into `develop`. A pull request with only patch updates merges itself when the
checks are green; minor and major updates wait for a maintainer.

## Releases

The platform has one version for its five images. A release is cut from `develop` into `release/X.Y`.

| Step | How |
|---|---|
| Candidate `vX.Y.Z-rc.N` | every push to the line builds the five images and a pre-release |
| Back into `develop` | `backport.yml` opens a pull request with the same change |
| Security fixes | a pull request into `develop` with the label `security` is carried to the three newest lines by `security.yml` |
| Release `vX.Y.Z` | `promote.yml` gives the candidate's images the version tag (no rebuild), publishes the release and opens a pull request into `main` |
| Retention | `cleanup.yml`, after each release |

Retention: the git tags of final releases are kept forever. Candidates are deleted after their release. The newest minor
keeps all its patches; each of the 10 minors before it keeps its latest patch (release page and images); older release
pages and images are removed. Releases and version tags are immutable: a published version is never pushed twice.

Commits and pull requests that automation opens wait for **Approve workflows to run** before their checks start.

## Settings the workflows rely on

Default branch `develop`. Environments `candidate` (branches `release/*`), `release` (`main`) and `build`
(`develop`, `release/*`), each with `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`. Branch protection and rulesets for
`develop`, `main` and `release/*` with signed commits. "Allow GitHub Actions to create and approve pull requests" and
auto-merge on. Labels `large-fix` and `security`.
