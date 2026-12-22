# Contract tests

The real `src/api/*` functions, with their zod schemas, against a real backend: the pages were once built against mocks, and
the first run against the backend found the schemas that did not fit the answers. These tests keep it fitted.

    mise run contract

raises the stack (a throwaway Postgres in Docker and the backend of `../backend`, or of `CONTRACT_BACKEND`, built and started on this
machine with secrets generated for the run), seeds an event, runs one story and removes everything it started, also when it fails.
Docker, Go and Node are needed. Nothing is read from a file with secrets; the accounts are made by the backend's own tools.

The story is one file in order (`walk.contract.ts`), each step in `scenarios/`: the organizer builds the event (two parts, a form with a
rule, teams), the people play (answers, hints, reports, the form), the organizer works on it (reports, a case, corrections and the
message to the teams, the results with the rating, a screen), the second part brings the text questions (a text, a text a person
reviews), then the reminders, the rights of each role and a sweep of every reader that takes only the event.

A step fails on a schema that does not fit an answer (the message names the field), on a 5xx anywhere in the run, and on a wrong
status or right. What is not tested without a laboratory is named in `scenarios/sweep.ts`.

`scripts/contract-stack.sh up|down` is the stack alone (`CONTRACT_STATE` names its folder), for working on one step by hand:

    export CONTRACT_STATE=$(mktemp -d); set -a; . "$(scripts/contract-stack.sh up)"; set +a
    npx vitest run --config vitest.contract.config.mts
    scripts/contract-stack.sh down

The story changes the data of its own event, so a second run needs a new stack.
