# How the fork's commits were regrouped

On 2026-12-12 the fork's 86 commits on top of `origin/main` became 38, with the same code. The old history is the branch `prime-before-squash-2026-12-12`. To do it again when commits have piled up:

## Rules

Those of the `prime-combine-commits` skill in `~/code/system/nixpkgs/.claude/skills` (read its SKILL.md), as far as they apply: a follow-up or review fix goes into the commit that it fixes, with the message rewritten to describe the result and to keep the reasoning and the AI trailers; a commit and its revert both go, and what was learned goes into a "Not done" paragraph; AGENTS.md is one commit and ai-notes/ is one commit, last. Here also:

- One commit per change that could go upstream on its own. A fix of an upstream bug stays its own commit even if a review of a fork commit found it; a fix of something the fork introduced is folded in.
- A commit with two unrelated changes is split by path (the first two commits, pasted from a ChatGPT conversation, became four).
- Lines that commits added and a later commit removed everywhere (the `// Model-output:` comments) never appear.

## Mechanics

An interactive rebase stops on dozens of conflicts here: the fixes to fold are interleaved with other commits in `stylesheet-modifier.ts` and `index.ts`, and most commits append tests to the end of the same test files. `ai-notes/regroup-commits.py` builds the new history from weaves of the files instead, which can't conflict (its docstring has the plan format):

1. `~/code/system/nixpkgs/.claude/skills/prime-combine-commits/scripts/start.sh BASE` in this repository makes the work directory W with a clone and the numbered `commits.txt`. BASE is the upstream commit that the fork sits on, `git merge-base prime origin/main` (aacfd23735bc in 2026-12).
2. `python3 -I ai-notes/regroup-commits.py W check`, then `… W deps`: which commit deletes whose lines is most of what decides the groups and their order.
3. Write `W/plan.py`, run `… W build --draft`, and check every new commit (below) before writing messages; then write `W/msgs/NAME` and build again. Commit ids change with every build, the trees don't (but for the last commit, when `FILES` puts ids into a note): save the checked build's `W/new.txt`, and compare `git rev-parse ID^{tree}` for its ids with the final build's.
4. Land with `git branch prime-before-squash-DATE OLD` and the nixpkgs skill's `prime-security-sweep/scripts/land.sh --rewritten W/nixpkgs OLD`, which moves `prime` only if it is still at OLD. First make sure that no other session is waiting on a review (`ps -eo lstart,cmd | grep review-commits`, and the cwd of each in `/proc/PID/cwd`): in 2026-12 a session that had been quiet for an hour was waiting on one, and committed its follow-ups 30 minutes after the landing. They went on top as ordinary commits, but its amend or reword would have hit the wrong commit.

Checking every new commit: the script only knows lines, so it misses a commit that uses what a later commit defines (the first plan had one: a call with an argument that a later commit added, which `tsc` caught). Run the checks of AGENTS.md on each new commit, in a `git clone --shared` of W's clone with `node_modules` symlinked. Several clones can run at once if Karma gets its own network namespace, as its echo server's port is fixed: `bwrap --dev-bind / / --unshare-net -- npx karma start …`. The suite takes a minute at the tip, and 36 commits in four clones took about 8 minutes. Don't let two runs share a clone: results get mixed without any error. For a new commit that touches `stylesheet-proxy.ts` or `tests/browser`, also run the extension tests (`ai-notes/How to test Dynamic Mode changes.md`). For a claim in a message that a test fails without its change, run the new commit's tests on its parent's `src` (`git checkout --no-overlay ID^ -- src`; without `--no-overlay`, files that the commit adds under `src` stay).

## Messages

- In `W/msgs/*` and in a note listed in the plan's `FILES`, write `{{N}}` for old commit N; the script fills in the id of the new commit. Never type or complete an id by hand: the handoff note had 19 ids whose first 9 digits were right and whose last 3 were not.
- The October commits had no `Session-file:`; the sessions were found by searching `~/.claude/projects/*/*.jsonl` for the prompt texts that their messages quoted.
- A claim such as "the test fails without this change" or a measurement belongs to the old commit in its old place. Keep it only if it still holds for the combined commit, or say what it was measured on.

## The plan of 2026-12-12

The numbers are positions in `git rev-list --reverse aacfd23735bc..prime-before-squash-2026-12-12`.

```python
GROUPS = [
    ("matrix", ["2:modify-colors"]),
    ("canvas", ["2:image", 15]),
    ("declarations-once", ["1:css-rules", "1:stylesheet-modifier"]),
    ("cancel-async", [6]),
    ("forget-texts", [8]),
    ("variables", [9, 19, 53]),
    ("serialize-once", [10]),
    ("reuse-managers", [11]),
    ("share-override", [12, 20]),
    ("rule-order", [7, 17]),
    ("forget-roots", [13, 22, 52, 56, 60, 61, 76, "77:index.ts"]),
    ("proxy-owners", [14, 21, 51, 68, 80, 81]),
    ("palette", [16, 23]),
    ("type-change", [18]),
    ("inline-batches", [24, 30, 47]),
    ("sibling-search", ["1:style-position", 25, 29]),
    ("throttle", [33, 36]),
    ("rebuild-once", [26, 31, 48, 55, 57]),
    ("invert-once", [27]),
    ("filtered-cache", [28]),
    ("invert-body", [32]),
    ("pdf", [34]),
    ("theme-color", [35, 50]),
    ("color-scheme", [42, 44, 45, 62, 63, 71]),
    ("import-destroyed", [59, "77:style-manager.ts", "77:style-override"]),
    ("one-cache", [64]),
    ("ignore-images", [65, 73]),
    ("svg-logos", [66, 72]),
    ("rule-parents", [67, 79, 82]),
    ("watch-event", [69]),
    ("declaration-sheet", [70, 75]),
    ("unmanageable", [74]),
    ("rendering-change", [78]),
    ("not-connected", [83]),
    ("same-sheets", [84]),
    ("firefox-groups", [85]),
    ("agents", [3, 4, 37, 38, 39, 41]),
    ("ai-notes", [43, 46, 58, 86]),
]
NEVER = {5, 49, 54}
ALWAYS = {40}
# The hunks of 80 that rename the tests of 68, 69 and 70 go with those tests
FOLLOW = {(80, "tests/inject/dynamic/stylesheet-proxy.tests.ts")}
INSIDE_OK = set()
FILES = {"ai-notes/Handoff after the GPT-6.3 Astra review of the fork.md": "handoff.md"}
```
