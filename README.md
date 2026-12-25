# Cyber ICE Box platform

A self-hosted platform for cybersecurity competitions and hands-on training: an exercise catalog, event sites with a
scoreboard, and labs that participants reach from the browser or over VPN. One API server keeps the users, events and
exercises and serves every site; each event has its own address under one base domain. The labs are run by the
[Cyber ICE Box laboratory](https://github.com/cybericebox/laboratory).

- [`backend`](backend): the API server and background jobs (Go, PostgreSQL). Image `cybericebox/backend`.
- [`id`](id): sign-in and account. Image `cybericebox/id-frontend`, dev port 3001.
- [`admin`](admin): platform administration. Image `cybericebox/admin-frontend`, dev port 3002.
- [`exercises`](exercises): exercise catalog and editor. Image `cybericebox/exercises-frontend`, dev port 3005.
- [`event`](event): the site of each event. Image `cybericebox/event-frontend`, dev port 3003.

The five parts were separate repositories before; the commits of their `develop` and `main` branches are all here, and
earlier releases are tagged `<folder>/vX.Y.Z`.

## Run locally

You need [mise](https://mise.jdx.dev), PostgreSQL, and for uploads and mail an S3-compatible store and an SMTP server.
Run `mise install` here and in the folder you work on.

- Backend: put the settings in `backend/.env` (never committed, see [backend/README.md](backend/README.md)), then
  `cd backend && mise run run-local`.
- A site: `cd <folder> && npm ci && cp .env.example .env.local`, fill in the values, then `npm run dev`.

## Build and test

- `mise run check`: lint, tests and builds of all parts.
- `cd <folder> && mise run <task>`: one part; `mise tasks` lists its commands.
- `docker build -f backend/Dockerfile backend`, `docker build -f id/deploy/Dockerfile id` (the same for the other
  sites): the images. Docker is also needed for the database tests.

## Links

- Documentation: [docs.cybericebox.com](https://docs.cybericebox.com)
- [CONTRIBUTING.md](CONTRIBUTING.md): branches, checks and releases
- Vulnerabilities: **security@cybericebox.com**, not a public issue ([SECURITY.md](SECURITY.md))
- Licence: [Apache 2.0](LICENSE)
