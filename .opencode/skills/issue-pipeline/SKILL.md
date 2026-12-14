---
name: issue-pipeline
description: >-
  Run one GitHub issue through the full pipeline: a flash agent plans it with
  the user, an independent reviewer verifies the plan, a flash agent implements
  it, the reviewer checks the result, and the issue is closed — autonomous from
  the approved plan to the close. Use when the user runs `/issue <N>` or says
  "issue pipeline", "run the pipeline for issue N", or wants a ticket done
  away from keyboard. Do not use for multi-issue coordination (orchestration),
  for a single focused change, or in read-only grading skills and student
  repositories.
license: MIT
compatibility: opencode
metadata:
  category: workflow
  scope: github
---

# Issue Pipeline

> **Vendored from `georgernstgraf/opencode-helpers`** (`skills/issue-pipeline`,
> commit `d8d8a09`, synced 2026-12-14, #242). Two changes against upstream: the
> state script is addressed at its **repo path** (`.opencode/skills/issue-pipeline/scripts/`)
> instead of `~/.config/opencode/…`, so the pipeline works on clones without a
> global OpenCode config (e.g. the dev VPS user `catchlogx`); and the project
> copies of the three agents (`.opencode/agents/issue-*.md`) plus the `/issue`
> command (`.opencode/commands/issue.md`) belong to this vendored set. Keep in
> sync with upstream when it changes.

One issue, five phases, three sub-agents. The main session is the orchestrator:
it dispatches, relays, records state and escalates. It never authors the plan
or the code — that is what keeps its context small enough to hold the loops.

| Role | Agent file | Model |
| --- | --- | --- |
| Planner (flash) | `agents/issue-planner.md` | from the agent file's frontmatter |
| Reviewer (independent) | `agents/issue-reviewer.md` | from the agent file's frontmatter |
| Worker (flash) | `agents/issue-worker.md` | from the agent file's frontmatter |

**The agent file's frontmatter is the single source of truth for the model.**
The orchestrator dispatches WITHOUT a `model` parameter — the frontmatter
decides. Changing a model means editing the agent file's frontmatter, nothing
else; no skill text repeats the pin.

The reviewer comes from a different model family than the planner and worker
on purpose: a same-family reviewer shares the planner's blind spots. This
family-independence rule is the hard constraint; which concrete models sit in
the frontmatters is the owner's call.

**Visibility rule:** every dispatch and every progress report names the
agent's role together with its model and provider, read from the agent file's
frontmatter — e.g. `Issue Planner [<provider>/<model>]: Plan Issue #247`. The
user must never have to guess which model is working; a substitute model
(phase 2) is named the same way. The frontmatter stays the single source of
truth — no skill text repeats the pin.

Sessions follow the same split: the planner and the worker keep ONE session
across all rounds — their context compounds. The reviewer starts a FRESH
session every round; its independence lives in the context it does not share.

## Non-default behaviors

1. **User interaction happens in phase 1 only.** From the approved plan to the
   close the pipeline runs without asking. The only exits are an escalation
   (round cap, fundamental blocker) and a close that needs the user. A loop
   that stops shrinking its blocking count escalates before its cap; a visibly
   converging loop may use its full budget.
2. **The script counts, not the model.** Every reviewer verdict is registered
   with [scripts/pipeline-state.py](scripts/pipeline-state.py). The script
   prints the decision (`CONTINUE`, `APPROVED`, `ESCALATE`); the orchestrator
   acts on that line and never keeps the round count in its own context.
   Owner-authorized round extensions go through the script too
   (`$STATE budget --phase <p> --rounds <n>`, counter reset included); the
   state file is never hand-edited.
3. **Push, then review.** The worker commits and pushes green units directly
   to the trunk line (the `issue-workflow` policy). Review findings become
   follow-up commits; nothing stays committed-but-not-pushed.

## Preconditions

- A Git repository with a GitHub remote. In an SVN working copy or a repository
  without an issue system, stop and report — this pipeline is issue-centred.
- Repository freshness per `AGENTS.global.md` (fetch; fast-forward only when
  nothing is local; with local changes report and let the user decide).
- The issue exists and is open: `gh issue view <N> --json title,body,comments`.
  Announce it ("Working under issue #<N>: <title>").

## Working directory

Create the per-user temp directory with the script:

```bash
python3 .opencode/skills/issue-pipeline/scripts/pipeline-state.py tmpdir
```

It prints `/tmp/opencode-<username>` (or a fresh private directory when that
name is taken by another user). The pipeline state and the plan file live
there, never in the repository:

```bash
STATE="python3 .opencode/skills/issue-pipeline/scripts/pipeline-state.py --tmpdir <dir>"
$STATE init --repo <owner>/<repo> --issue <N>
```

`init` prints `NEW planning` or `RESUME <phase>` — after a lost session, run
`/issue <N>` again and pick up at the printed phase. The plan comment on the
issue is the canonical plan; the plan file is a working copy.

Owner asides that arrive mid-loop — clarifications, re-scopings, accepted
risks — are recorded by the orchestrator in a notes file in the working
directory (`close-notes.txt`) and travel as fixed constraints into every
subsequent brief; phase 5 hands them to `knowledge-persistence` for the
`docs/ai/` write-back.

## Phase 1 — Planning (interactive)

Dispatch the **planner** with a brief that carries only what it cannot look up:
the issue number, the repository path, the plan file path, and the repo's
knowledge entry point (`docs/ai/index.md` or the order in its `AGENTS.md`).

The planner reads the onboarding files, the issue and the code, writes the
plan file and reports: the files it read (one line each — the reviewer checks
this list against the bootstrap order), a size classification, and **all**
open questions in one batch, each with a proposed answer. The plan also
carries the supersession sweep: every other open ticket classified against
the current one (`superseded-by-this` / `overlaps` / `unrelated`; the
planner agent owns the mechanics). Uncertain classifications surface as
owner-decision questions in the same round — the user approves the ticket
closures together with the plan.

- **Question sieve (before the first user interaction).** Dispatch the
  **reviewer** once in its Frage-Sieb mode (see `agents/issue-reviewer.md`)
  with the question list. It classifies every question — `owner-decision`
  stays in the user round, `planner-decidable` is dropped with its answer and
  evidence, duplicates are merged — and MAY ADD questions the planner failed
  to ask, by the same evidence rule. "Needs-owner" is justified only by what
  is NOT derivable from the repository (a preference, a product call, a risk
  acceptance). The sieve consumes no round budget (it runs before
  `$STATE enter --phase plan_review`). Dropped questions appear in the user
  round as one transparency line each ("already settled — applying X
  (source: …)"), overridable by typing a custom answer.
- Ask the user the surviving questions in one round (`question` tool);
  accepting the proposed answers is one reply. The user may grill the plan
  (`grilling` skill) — relay each answer round to the planner's session.
- **Bypass:** a classification of `trivial` (one file, one verification cycle)
  ends the pipeline. Do the change directly in the session under
  `issue-workflow`; delegation would cost more than the change.
- **Hand-over:** a classification of `epic` (several sub-issues with
  dependencies) ends the pipeline in favour of the `orchestration` skill.

When the user approves the plan, post it as one comment
(`gh issue comment <N> --body-file <plan file>`), record the comment id
(`$STATE comment --id <id>`) and enter the review loop
(`$STATE enter --phase plan_review`).

## Phase 2 — Plan review (autonomous loop)

Dispatch the **reviewer** with the issue number and the plan file path. It
reads the repository itself — verifying each superseded-ticket claim against
the actual issue; a wrong claim is blocking — and answers with a verdict in
this exact shape:

```json
{ "verdict": "approved" | "objections",
  "blocking":     [ { "id": "...", "location": "path:line", "problem": "...",
                      "evidence": "...", "required_change": "..." } ],
  "non_blocking": [ { "id": "...", "location": "...", "suggestion": "..." } ] }
```

Only `blocking` items keep the loop open. The reviewer reports the JSON and
writes nothing — the orchestrator saves it to a verdict file and registers it:

```bash
$STATE verdict --phase plan_review --file <verdict file>
```

- `CONTINUE n/<budget>` — send every blocking item to the planner's **existing**
  session (its session ID), have it revise the plan file and answer each item,
  then update the plan comment in place and dispatch the reviewer again.
- `APPROVED` — append the non-blocking suggestions to the plan as an optional
  section, update the plan comment, go to phase 3.
- `ESCALATE` — stop the loop. Report the open blocking items to the user and
  wait; do not start the implementation on a contested plan.

To update the comment in place:
`gh api --method PATCH repos/<owner>/<repo>/issues/comments/<id> -F body=@<plan file>`.

If the reviewer fails to start or reports a provider error (quota, rate limit,
authentication — not a poor review), re-dispatch it once WITHOUT a `model`
override. If the same provider errors again, ask the user for a substitute
model — the only hard constraint is the family rule (≠ planner/worker
family) — dispatch the substitute without an override, and say the
substitution in the report (visibility rule: name provider and model).

## Phase 3 — Implementation (autonomous)

Before the worker starts, record the base commit of the diff:

```bash
$STATE base --sha "$(git rev-parse HEAD)"
```

Only once the worker has reported, open the code review loop with
`$STATE enter --phase code_review` (refused without the base commit; a
mis-sequenced enter is corrected with `$STATE phase --set implementation`).

The brief points at the plan file and follows the mandatory delegation
components of the `orchestration` skill: step 0 pull (abort and report on
divergence), self-discovery over a fixed file list, atomic finish (commit and
push, or an explicit blocker), process cleanup, and the report shape (files
changed, exact commands, pushed SHAs, pass/fail per verification). Commits
reference the issue (`(#<N>)`) and are green — `issue-workflow` owns both
rules. Fork-policy repositories follow the `fork-policy` skill.

The worker never closes the issue. A fundamental blocker (a design decision, a
missing dependency) comes back as the report and goes to the user.

## Phase 4 — Code review (autonomous loop)

Once the code review loop is open, dispatch the **reviewer** again with the
issue number, the plan file and the
diff range (`git diff <base>..<HEAD>`; the base is in `$STATE show`). It
checks test quality (forced execution, not a cached green), unnecessary
complexity, and conformance to the plan's checklist. The reviewer is
read-only by design: it reads tests and artifacts but runs no build.

Register the verdict with `$STATE verdict --phase code_review --file <file>`.

- `CONTINUE n/<budget>` — send the blocking items to the worker's **existing**
  session; it fixes them in green follow-up commits and reports.
- `APPROVED` — run the post-flight sweep of the `orchestration` skill: in the
  touched repository `git status -sb` and `git log origin/main..HEAD`, kill
  stray processes, and run one forced, filtered aggregate verification against
  the pushed state yourself. Spot-check one claim of the worker's report.
- `ESCALATE` — stop and report the open items to the user.

## Phase 5 — Close

Apply the completion criteria of `issue-workflow`: the implementation covers
the issue goal, verification is green, no sub-issue is open, and the user has
not signalled anything against closing. Knowledge persistence (with the
close-notes) runs **before** the close, as the issue's last commit — the
pre-close pattern of `issue-workflow`.

- The plan states one of two closing conditions. **Autonomous:** close the
  issue and name the number in the final message.
- **User action needed** (the plan names what, e.g. a device check): do not
  close. Report what is done and what the user has to do.
- **Superseded tickets:** for every ticket the approved plan names as
  `superseded-by-this` — and only those — close it with a referencing
  comment (`superseded by #<N>, implemented in <sha>`) once verification is
  green. The list was user-approved in phase 1 and reviewer-verified in
  phase 2; anything beyond it needs its own approval.

## Report

The final message names the issue, the pushed commits, the verification
result, both review outcomes (rounds used), the superseded tickets closed
(if any), and anything left for the user. It also names which role ran on
which provider and model (visibility rule).

## Pointers

- `issue-workflow` owns the issue lifecycle: duplicate check, commit rules,
  closing. Do not restate its commands here.
- `orchestration` owns multi-issue decomposition and the delegation brief
  components used in phases 3 and 4.
- `grilling` owns the plan stress-test in phase 1.
- `knowledge-persistence` owns the `docs/ai/` bootstrap order the planner reads.

## Done when

- [ ] The plan was posted as a comment and updated in place after each round.
- [ ] Every reviewer verdict was registered with the state script; no loop ran
  past its budget without an escalation.
- [ ] The implementation was pushed, issue-linked and green, and an
  independent aggregate verification passed against the pushed state.
- [ ] The issue was closed, or the user got a report naming the action that
  only they can take.
- [ ] Approved superseded tickets (if any) were closed with referencing
  comments.
