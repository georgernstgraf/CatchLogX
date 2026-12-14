#!/usr/bin/env python3
"""Durable state for the `issue-pipeline` skill (stdlib only, hermetic).

The orchestrator calls this script instead of counting loop rounds in its own
context: a model that has to remember "which round are we in" across a long
autonomous session is the weakest link of the pipeline. The state file holds
the facts, the script decides CONTINUE / ADVANCE / ESCALATE.

Subcommands (one line on stdout, exit code 0 on success; a refused input
prints the reason and exits non-zero):

  tmpdir                         print the per-user temp directory (created)
  init   --repo O/R --issue N    create the state file (idempotent)
  show                           print the state as JSON
  comment --id ID                record the plan comment id
  enter  --phase P               open a loop (plan_review, code_review)
  base   --sha SHA               record the pre-implementation commit
  verdict --phase P --file F     register a reviewer verdict (JSON) for loop
                                 phase P and print the loop decision
  budget --phase P --rounds N    grant a fresh N-round budget for loop phase P
                                 (owner-authorized extension; resets the
                                 consumed-round count; default: MAX_ROUNDS)
  phase  --set P                 correct the main phase (correction tool; the
                                 normal flow never needs it)

Loop phases are `plan_review` and `code_review`; each runs on its own budget
(default MAX_ROUNDS verdicts, extendable via `budget`), and only an `approved`
verdict leaves a loop. The main phase order is
planning -> plan_review -> implementation -> code_review -> closing.
"""

import argparse
import json
import os
import pwd
import sys
import tempfile

MAX_ROUNDS = 5
PHASES = ["planning", "plan_review", "implementation", "code_review", "closing"]
LOOP_PHASES = ("plan_review", "code_review")
NEXT_AFTER = {"plan_review": "implementation", "code_review": "closing"}
VERDICT_KEYS = ("verdict", "blocking", "non_blocking")


def user_name():
    """Login name of the current user ($USER is unreliable in agents)."""
    try:
        return pwd.getpwuid(os.getuid()).pw_name
    except KeyError:
        return str(os.getuid())


def user_tmpdir(base=None, user=None):
    """Per-user temp directory `/tmp/opencode-<user>`.

    `/tmp/opencode` is not writable for every agent user on multi-user hosts.
    The per-user name is predictable, so on a shared /tmp somebody else could
    have created it first — then fall back to a fresh private directory.
    """
    base = base or os.environ.get("TMPDIR", "/tmp") or "/tmp"
    path = os.path.join(base, "opencode-{}".format(user or user_name()))
    if not os.path.exists(path):
        try:
            os.makedirs(path, mode=0o700)
        except FileExistsError:
            pass
    if os.path.isdir(path) and os.stat(path).st_uid == os.getuid():
        return path
    return tempfile.mkdtemp(prefix="opencode-{}-".format(user or user_name()), dir=base)


def state_path(args):
    """The state file — the single `*.json` in `<tmpdir>/issue-pipeline/`.

    `init` knows repo and issue; every later command addresses the one state
    file of the temp directory (one pipeline per user and host at a time).
    """
    folder = os.path.join(args.tmpdir, "issue-pipeline")
    if args.repo and args.issue:
        name = "{}-{}.json".format(args.repo.replace("/", "-"), args.issue)
        return os.path.join(folder, name)
    found = []
    if os.path.isdir(folder):
        found = sorted(
            name for name in os.listdir(folder)
            if name.endswith(".json") and os.path.isfile(os.path.join(folder, name))
        )
    if len(found) != 1:
        sys.exit(
            "expected exactly one state file in {}, found {}".format(folder, len(found))
        )
    return os.path.join(folder, found[0])


def load(args):
    try:
        with open(args.path, encoding="utf-8") as handle:
            return json.load(handle)
    except FileNotFoundError:
        sys.exit("no state file: {} — run `init` first".format(args.path))
    except ValueError as error:
        sys.exit("corrupt state file {}: {}".format(args.path, error))


def store(args, state):
    os.makedirs(os.path.dirname(args.path), exist_ok=True)
    with open(args.path, "w", encoding="utf-8") as handle:
        json.dump(state, handle, indent=2, sort_keys=True)
        handle.write("\n")


def cmd_tmpdir(args):
    print(user_tmpdir(base=args.base, user=args.user))


def cmd_init(args):
    path = state_path(args)
    if os.path.exists(path):
        state = load(args)
        if state.get("repo") != args.repo or state.get("issue") != args.issue:
            sys.exit("state file {} belongs to another issue".format(path))
        print("RESUME {}".format(state["phase"]))
        return
    state = {
        "repo": args.repo,
        "issue": args.issue,
        "phase": "planning",
        "rounds": {"plan_review": 0, "code_review": 0},
        "budget": {p: MAX_ROUNDS for p in LOOP_PHASES},
        "base": None,
        "comment": None,
    }
    args.path = path
    store(args, state)
    print("NEW planning")


def cmd_show(args):
    print(json.dumps(load(args), sort_keys=True))


def cmd_enter(args):
    """Move to a phase that no verdict opens."""
    state = load(args)
    allowed = {
        "plan_review": state["phase"] == "planning" and state["comment"],
        "code_review": state["phase"] == "implementation" and state["base"],
    }
    if not allowed.get(args.phase):
        sys.exit(3)
    state["phase"] = args.phase
    store(args, state)
    print("ENTER {}".format(args.phase))


def cmd_base(args):
    state = load(args)
    if state["phase"] != "implementation":
        sys.exit(3)
    state["base"] = args.sha
    store(args, state)
    print("BASE {}".format(args.sha))


def cmd_comment(args):
    state = load(args)
    if state["phase"] not in ("planning", "plan_review"):
        sys.exit(3)
    state["comment"] = args.id
    store(args, state)
    print("COMMENT {}".format(args.id))


def parse_verdict(text):
    """Validate a reviewer verdict; raises ValueError with a useful message."""
    try:
        verdict = json.loads(text)
    except ValueError as error:
        raise ValueError("verdict is not JSON: {}".format(error))
    if not isinstance(verdict, dict):
        raise ValueError("verdict must be a JSON object")
    for key in VERDICT_KEYS:
        if key not in verdict:
            raise ValueError("verdict lacks the field `{}`".format(key))
    if verdict["verdict"] not in ("approved", "objections"):
        raise ValueError("verdict must be `approved` or `objections`")
    for key in ("blocking", "non_blocking"):
        if not isinstance(verdict[key], list):
            raise ValueError("`{}` must be a list".format(key))
    if verdict["verdict"] == "approved" and verdict["blocking"]:
        raise ValueError("`approved` with blocking objections is contradictory")
    if verdict["verdict"] == "objections" and not verdict["blocking"]:
        raise ValueError("`objections` without a blocking objection is contradictory")
    return verdict


def cmd_budget(args):
    """Grant a fresh owner-authorized round budget for a loop phase."""
    state = load(args)
    if args.phase not in LOOP_PHASES:
        sys.exit(2)
    budget = state.setdefault("budget", {p: MAX_ROUNDS for p in LOOP_PHASES})
    budget[args.phase] = args.rounds
    state["rounds"][args.phase] = 0
    store(args, state)
    print("BUDGET {} = {} rounds (counter reset)".format(args.phase, args.rounds))


def cmd_phase(args):
    """Correct the main phase (correction tool; the normal flow never needs it)."""
    state = load(args)
    if args.set not in PHASES:
        sys.exit(2)
    state["phase"] = args.set
    store(args, state)
    print("PHASE {}".format(args.set))


def cmd_verdict(args):
    state = load(args)
    if args.phase not in LOOP_PHASES:
        sys.exit(2)
    if state["phase"] != args.phase:
        sys.exit(3)
    budget = state.get("budget", {}).get(args.phase, MAX_ROUNDS)
    if state["rounds"][args.phase] >= budget:
        sys.exit("{} cap reached — escalate to the user".format(args.phase))
    with open(args.file, encoding="utf-8") as handle:
        text = handle.read()
    try:
        verdict = parse_verdict(text)
    except ValueError as error:
        sys.exit("rejected verdict in {}: {}".format(args.file, error))
    rounds = state["rounds"][args.phase] + 1
    state["rounds"][args.phase] = rounds
    if verdict["verdict"] == "approved":
        state["phase"] = NEXT_AFTER[args.phase]
    store(args, state)
    if verdict["verdict"] == "approved":
        print("APPROVED after round {} -> {}".format(rounds, state["phase"]))
    elif rounds >= budget:
        print("ESCALATE {} cap {} reached: {} blocking".format(args.phase, budget, len(verdict["blocking"])))
    else:
        print("CONTINUE {}/{}: {} blocking".format(rounds, budget, len(verdict["blocking"])))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--tmpdir", help="state directory (default: per-user tmpdir)")
    sub = parser.add_subparsers(dest="command", required=True)

    tmp = sub.add_parser("tmpdir")
    tmp.add_argument("--base", help="parent directory (default: $TMPDIR or /tmp)")
    tmp.add_argument("--user", help="user name for the directory (default: current user)")
    tmp.set_defaults(func=cmd_tmpdir)

    init = sub.add_parser("init")
    init.add_argument("--repo", required=True, metavar="OWNER/REPO")
    init.add_argument("--issue", required=True)
    init.set_defaults(func=cmd_init)

    sub.add_parser("show").set_defaults(func=cmd_show)

    enter = sub.add_parser("enter")
    enter.add_argument("--phase", required=True, choices=list(LOOP_PHASES))
    enter.set_defaults(func=cmd_enter)

    base = sub.add_parser("base")
    base.add_argument("--sha", required=True)
    base.set_defaults(func=cmd_base)

    comment = sub.add_parser("comment")
    comment.add_argument("--id", required=True)
    comment.set_defaults(func=cmd_comment)

    verdict = sub.add_parser("verdict")
    verdict.add_argument("--phase", required=True, choices=LOOP_PHASES)
    verdict.add_argument("--file", required=True)
    verdict.set_defaults(func=cmd_verdict)

    budget = sub.add_parser("budget")
    budget.add_argument("--phase", required=True, choices=list(LOOP_PHASES))
    budget.add_argument("--rounds", type=int, default=MAX_ROUNDS)
    budget.set_defaults(func=cmd_budget)

    phase = sub.add_parser("phase")
    phase.add_argument("--set", dest="set", required=True, choices=PHASES)
    phase.set_defaults(func=cmd_phase)

    args = parser.parse_args(argv)
    args.repo = getattr(args, "repo", None)
    args.issue = getattr(args, "issue", None)
    if args.command != "tmpdir":
        args.tmpdir = args.tmpdir or user_tmpdir()
        args.path = state_path(args)
    args.func(args)


if __name__ == "__main__":
    main()
