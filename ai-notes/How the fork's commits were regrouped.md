# How the fork's commits were regrouped

On 2026-12-12 the fork's 86 commits on top of `origin/main` became 38, with the same code. The old history is the branch `prime-before-squash-2026-12-12`. To do it again when commits have piled up:

## Rules

Those of the `prime-combine-commits` skill in `~/code/system/nixpkgs/.claude/skills` (read its SKILL.md), as far as they apply: a follow-up or review fix goes into the commit that it fixes, with the message rewritten to describe the result and to keep the reasoning and the AI trailers; a commit and its revert both go, and what was learned goes into a "Not done" paragraph; AGENTS.md is one commit and ai-notes/ is one commit, last. Here also:

- One commit per change that could go upstream on its own. A fix of an upstream bug stays its own commit even if a review of a fork commit found it; a fix of something the fork introduced is folded in.
- A commit with two unrelated changes is split by path (the first two commits, pasted from a ChatGPT conversation, became four).
- Lines that commits added and a later commit removed everywhere (the `// Model-output:` comments) never appear.

## Mechanics

An interactive rebase stops on dozens of conflicts here: the fixes to fold are interleaved with other commits in `stylesheet-modifier.ts` and `index.ts`, and most commits append tests to the end of the same test files. `ai-notes/regroup-commits.py` builds the new history from weaves of the files instead, which can't conflict (its docstring has the plan format):

1. `~/code/system/nixpkgs/.claude/skills/prime-combine-commits/scripts/start.sh origin/main` in this repository makes the work directory W with a clone and the numbered `commits.txt`.
2. `python3 -I ai-notes/regroup-commits.py W check`, then `… W deps`: which commit deletes whose lines is most of what decides the groups and their order.
3. Write `W/plan.py`, run `… W build --draft`, and check every new commit (below) before writing messages; then write `W/msgs/NAME` and build again. Commit ids change with every build, the trees don't: compare `git rev-parse ID^{tree}` for the ids in `W/new.txt` with the checked build's.
4. Land with `git branch prime-before-squash-DATE OLD` and the nixpkgs skill's `prime-security-sweep/scripts/land.sh --rewritten W/nixpkgs OLD`, which moves `prime` only if it is still at OLD.

Checking every new commit: the script only knows lines, so it misses a commit that uses what a later commit defines (the first plan had one: a call with an argument that a later commit added, which `tsc` caught). Run the checks of AGENTS.md on each new commit, in a `git clone --shared` of W's clone with `node_modules` symlinked. Several clones can run at once if Karma gets its own network namespace, as its echo server's port is fixed: `bwrap --dev-bind / / --unshare-net -- npx karma start …`. The suite takes a minute at the tip, and 36 commits in four clones took about 8 minutes. Don't let two runs share a clone: results get mixed without any error. For a claim in a message that a test fails without its change, run the new commit's tests on its parent's `src` (`git checkout ID^ -- src`).

## Messages

- In `W/msgs/*` and in a note listed in the plan's `FILES`, write `{{N}}` for old commit N; the script fills in the id of the new commit. Never type or complete an id by hand: the handoff note had 19 ids whose first 9 digits were right and whose last 3 were not.
- The October commits had no `Session-file:`; the sessions were found by searching `~/.claude/projects/*/*.jsonl` for the prompt texts that their messages quoted.
- A claim such as "the test fails without this change" or a measurement belongs to the old commit in its old place. Keep it only if it still holds for the combined commit, or say what it was measured on.
