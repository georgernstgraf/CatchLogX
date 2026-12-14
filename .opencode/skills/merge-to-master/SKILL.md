---
name: merge-to-master
description: >-
  Merge dev into master and ship the result to the BOKU production machine
  through the interim, dispatch-only production-deploy.yml: safety check,
  delta analysis, prerequisites with exactly one user green-light gate,
  merge, CI wait, workflow dispatch, run watch, and a final prod check with
  the rollback recipe. Use when the user says "merge to master",
  "deploy to prod", "prod release", "auf Produktion bringen" or asks to ship
  master. Companion to the INTERIM deploy path — revisit when #144 (gated
  production deploy pipeline) lands: the push trigger returns and phases 4-6
  collapse into "merge and watch".
license: MIT
compatibility: opencode
metadata:
  category: workflow
  scope: github
---

# Merge to Master (and ship to prod)

Take `dev` to `master` and — after one explicit green light — to the BOKU
production machine. Six phases; interaction happens in phase 3 only. Everything
here runs from the repo root with `git`, `gh` and `curl` alone: **the
production machine is never touched directly.** The self-hosted `boku` runner
is the only deploy path, and production stays with the owner (AGENTS.md) —
this skill asks, it does not decide.

## Ground truth (verified 2026-12-14, re-verify when touching this file)

- `production-deploy.yml` is **`workflow_dispatch` only** — a merge to `master`
  deploys NOTHING by itself. It is the interim path (#142→#143) until #144
  lands.
- Dispatch: `gh workflow run production-deploy.yml --ref master -f ref=<FULL
  40-char SHA>`. A **short SHA does not resolve** (`actions/checkout`, #163).
  The workflow itself verifies that the ref is reachable from `origin/master`
  — only master commits may reach production.
- `master` is protected: PR + 1 approval, conversations must be resolved,
  `enforce_admins` is **disabled** — the owner (admin) can merge without a
  second reviewer. State this fact in the green-light gate.
- Merge style: **merge commit** (no squash — it would falsify the dev-trunk
  story; linear history is not required).
- Rollback = re-dispatch the same workflow with the **previous master full
  SHA** — the job rebuilds that commit and republishes; deterministic.
- The workflow's **adopted-schema guard** refuses the deploy when production
  is not on the migration-tracked schema or a migration is half-applied —
  that is a hard stop, never a retry.
- Prod serves via nginx on `141.244.222.191:80`; the unit answers on
  `127.0.0.1:3001` inside the machine only. The external check may be
  BOKUnet-only — report reachability honestly.
- The machine runs **no container runtime** since #220; SSH exists over the
  BOKU VPN but is maintenance, not deploy.

## Phase 1 — Is it safe to deploy on prod?

- Repo freshness per `AGENTS.global.md`: fetch; fast-forward only when nothing
  is local; with local changes report and stop.
- CI green on the `dev` head: latest `gh run list --workflow ci.yml --branch
  dev` must be `success` **and** its head SHA must equal `origin/dev`. The
  run includes the `migration-drift` job — a red drift job blocks, full stop.
- Pending migrations: `git diff --name-status origin/master..origin/dev --
  prisma/migrations/` — list every new migration; each applies in-job via
  `prisma migrate deploy`. Migrations are allowed; silently unlisted ones are
  not.
- Last prod deploy state: if the most recent `production-deploy.yml` run
  **failed**, read why before proposing a new deploy.
- Machine constraints restated (see ground truth).
- Verdict: `SAFE` or `BLOCKED — <reason>`. A blocked verdict ends the run.

## Phase 2 — Do we need the merge?

- `git rev-list --count origin/master..origin/dev`:
  - `0` → no merge needed. But prod may still lag `master` (a rollback
    rewinds prod without rewinding master): compare `origin/master` with the
    head SHA of the last **successful** production deploy run. If they match,
    production is current — report and stop. If not, master itself needs a
    re-dispatch (phase 4 minus the merge).
- Otherwise summarize the delta: commits grouped by type (feat/fix/chore/docs),
  touched areas, and the migration list from phase 1.

## Phase 3 — Prerequisites and the green-light gate

- Draft the PR body: grouped changes, an explicit migration section (or
  "none"), the rollback recipe pointer, linked issue numbers.
- Protection facts for the user: PR + 1 approval + resolved conversations are
  required; `enforce_admins` is off, so the owner can merge directly.
- **STOP — exactly one user round.** Present: the delta summary, the
  migration list, the deploy target (`origin/master` as it will be after the
  merge), and the rollback recipe (previous master full SHA). Proceed only on
  explicit approval. From here to the end of phase 6 the run is unattended.

## Phase 4 — Merge and trigger the pipeline

1. `gh pr create --base master --head dev --title … --body-file …`
2. `gh pr merge <N> --merge` (merge commit, no squash).
3. Wait for CI on the `master` push: `gh run list --workflow ci.yml --branch
   master` until the run for the merge commit concludes; abort and report on
   failure.
4. Dispatch: `gh workflow run production-deploy.yml --ref master -f ref=$(git
   rev-parse origin/master)` — full SHA, always.
5. Resolve the run id: `gh run list --workflow production-deploy.yml --event
   workflow_dispatch --limit 1`.

## Phase 5 — Watch the GitHub Action

- `gh run watch <run-id> --exit-status`.
- On failure: `gh run view <run-id> --log-failed`, report the failed step and
  the unit state from the job's failure summary, and give the recovery recipe:
  **re-dispatch with the previous master full SHA** — the last known good
  release is rebuilt and republished deterministically. Do not retry blindly;
  the adopted-schema guard failing is a hard stop for the user to resolve.
  Escalate to the user.

## Phase 6 — Last check of prod

- Job summary (`gh run view <run-id>`): deployed commit and release path must
  match the requested SHA.
- External health check: `curl -fsS -o /dev/null -w '%{http_code}'
  http://141.244.222.191/` — if it is unreachable, say exactly that (likely
  BOKUnet-only from here) and rely on the job's internal health-check step
  (`127.0.0.1:3001`) as the authoritative signal.
- Final report: deployed SHA, run link, both check outcomes, and the rollback
  recipe verbatim:
  `gh workflow run production-deploy.yml --ref master -f ref=<previous-master-SHA>`

## When #144 lands

The gated pipeline restores the `master` push trigger for production deploys.
Then phases 4-6 shrink to: merge → CI → automatic deploy → watch the deploy
run. Rewrite this file; the dispatch command and the full-SHA caveats below
#163 become history. Until then this skill is the sanctioned path.

## Done when

- [ ] Phase 1 produced an explicit SAFE/BLOCKED verdict, not a feeling.
- [ ] The delta and the migration list were shown to the user before the gate.
- [ ] Exactly one green light was collected; phases 4-6 ran unattended.
- [ ] The merge commit is on `master`, CI green there, deploy dispatched with
      a full SHA.
- [ ] The deploy run was watched to completion; a failure was reported with
      the recovery recipe, not retried blind.
- [ ] The final report names the deployed SHA, the verification outcomes and
      the rollback recipe.
