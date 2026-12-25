# Cyber ICE Box platform

A self-hosted platform for cybersecurity competitions and hands-on training: a task catalog, event sites with a
scoreboard, and labs that participants reach from the browser or over VPN. The platform keeps the users, events and
tasks and serves the web interfaces. The labs themselves are run by the
[Cyber ICE Box laboratory](https://github.com/cybericebox/laboratory), which also works on its own.

Documentation: [docs.cybericebox.com](https://docs.cybericebox.com).

## Parts

| Folder | What it is | Built with | Image | Dev port |
|---|---|---|---|---|
| [`backend`](backend) | The API server and background jobs | Go, PostgreSQL | `cybericebox/backend` | |
| [`id`](id) | Sign-in and account | Next.js, static export | `cybericebox/id-frontend` | 3001 |
| [`admin`](admin) | Platform administration | Next.js, static export | `cybericebox/admin-frontend` | 3002 |
| [`exercises`](exercises) | Task catalog and editor | Next.js, static export | `cybericebox/exercises-frontend` | 3005 |
| [`event`](event) | The site of each event | Next.js, server | `cybericebox/event-frontend` | 3003 |

## How they work together

```mermaid
flowchart LR
  id["id.DOMAIN"] --> api
  admin["admin.DOMAIN"] --> api
  exercises["exercises.DOMAIN"] --> api
  event["TAG.DOMAIN (event sites)"] --> api
  api["backend, api.DOMAIN"] --> db[("PostgreSQL")]
  api --> store[("S3-compatible storage")]
  api -- "gRPC, mutual TLS" --> lab["laboratory"]
```

Every site talks to one API, `api.<DOMAIN>`. People sign in on the ID site; the others send them there. Each event has
its own address under the same domain. One base domain is the only host setting: every address derives from it.

## Run it locally

You need [mise](https://mise.jdx.dev), PostgreSQL, and for uploads and mail an S3-compatible store and an SMTP server.
Docker is needed for the database tests and the images.

1. `mise install` here and in the folder of the part you work on.
2. Backend: put your settings in `backend/.env` (never committed, see [backend/README.md](backend/README.md)), then
   `cd backend && mise run run-local`.
3. A site: `cd <folder> && npm ci && cp .env.example .env.local`, fill in the values, then `npm run dev`.

## Build and test

Each folder has its own `mise.toml` with its pinned tools and tasks.

| Command | What it does |
|---|---|
| `mise run check` (here) | Lint, tests and builds of all parts |
| `mise run build`, `lint`, `test` (here) | That step for every part |
| `cd <folder> && mise run <task>` | One part; `mise tasks` lists its commands |

The pull request check also builds the images and runs the container tests. A pull request is checked only for the folders it changes ([`.github/scripts/route.py`](.github/scripts/route.py)).

## Images

The five images are on Docker Hub under [`cybericebox`](https://hub.docker.com/u/cybericebox). To build one:

```bash
docker build -f backend/Dockerfile backend        # the API server
docker build -f id/deploy/Dockerfile id           # the same for admin, exercises and event
```

## History

The five parts were developed in separate repositories before. All commits of their `develop` and `main` branches are
here with their original hashes and dates. Releases made before the move are tagged `<folder>/vX.Y.Z`. Pull request
numbers in older commit messages refer to the old repositories. To follow one file across the move, use
`git log --follow -- <path>`.

## Contributing, security, licence

- [CONTRIBUTING.md](CONTRIBUTING.md): branches, checks and releases.
- [SECURITY.md](SECURITY.md): report a vulnerability to **security@cybericebox.com**, not in a public issue.
- [Apache License 2.0](LICENSE).
