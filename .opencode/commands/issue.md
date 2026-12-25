---
description: Run GitHub issue N through the issue-pipeline (plan with the user, independent plan review, implementation, code review, close); without a number, list the open issues to pick from
---
Run the **`issue-pipeline` skill** for the issue named in `$ARGUMENTS`. Load
that skill and follow it phase by phase — do not invent a parallel procedure.
This session stays the orchestrator; the planner, the reviewer and the worker
run as sub-agents.

## Without an argument

If `$ARGUMENTS` is empty, list the open issues of the current repository and
let the user pick one:

`gh issue list --state open --limit 100 --json number,title,labels,updatedAt`

Show the ten most recently updated issues (number, title, labels, date of the
last update) and the total number of open issues. Ask with the `question` tool
which one to run, then continue below with the chosen number.

## With a number

- `$ARGUMENTS` must be a single issue number of the current repository.
  Anything else (text, `owner/repo#N`, several numbers): say what is wrong,
  show the usage (`/issue 57`) and stop.
- Start the pipeline for that issue in the current repository.
