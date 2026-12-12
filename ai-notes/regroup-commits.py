#!/usr/bin/env python3
"""Regroup a branch's commits (fold, split, reorder, drop) without a rebase.

Every file that the commits touch becomes a weave: a list of every line that the file
ever had, each with the commit and hunk that inserted it (commit 0: the base) and the
commit and hunk that deleted it. The file for any set of applied hunks is then the
lines whose inserter is applied (or the base) and whose deleter isn't, so no grouping
or order can conflict. A grouping can still be wrong, which `build` checks for: a hunk
must not come before the lines that it deletes or that surround it. What it can't see
is a commit that uses something a later commit defines, so type-check and test every
new commit.

Not handled, and refused: commits that delete or rename a file or change a file's
mode. Binary files and merges aren't handled either.

Usage: regroup-commits.py W check            the weaves reproduce every old commit
       regroup-commits.py W deps             per commit, whose lines it deletes
       regroup-commits.py W build [--draft]  make the branch prime-work in W's clone

W is a work directory as made by scripts/start.sh of the prime-combine-commits skill
in ~/code/system/nixpkgs/.claude/skills: a `git clone --shared` of the repository (in
W/nixpkgs), W/base and W/old (the ids of the base and of the old tip), and
W/commits.txt (tab-separated; number and id of each commit, oldest first).

W/plan.py defines:
  GROUPS     the new commits in order, as (name, members). A member is the number of
             an old commit, or "N:substring" for the part of commit N in the paths
             that contain the substring.
  NEVER      commits that aren't applied at all (a commit and its revert)
  ALWAYS     commits applied from the start. They may only delete lines that other
             commits insert, which then never appear.
  FOLLOW     optional, {(N, path)}: each hunk of commit N in path that changes lines
             of other commits goes into the latest new commit that has those lines
  INSIDE_OK  optional, {(N, M)}: commit N may insert between lines of M and precede it
  FILES      optional, {path: name}: W/files/name replaces path in the last commit

The message of a new commit is W/msgs/<name>; without that file, a commit with one
whole member keeps the member's message (with --draft, any commit keeps its first
member's). In the messages and in FILES, {{N}} or {{N:substring}} becomes the
12-character id of the new commit that old commit N (or that part of it) went into.
The author is the first member's, and the author date is the latest member's.
W/new.txt lists the new commits: number, id, name, members.
"""
import os
import re
import subprocess
import sys
from pathlib import Path

W = Path(sys.argv[1]).resolve()
REPO = W / "nixpkgs"
DRAFT = "--draft" in sys.argv
HUNK = re.compile(rb"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")


def git(*args, stdin=None, env=None):
    e = dict(os.environ, **(env or {}))
    return subprocess.run(["git", "-C", str(REPO), *args], input=stdin, env=e, check=True, stdout=subprocess.PIPE).stdout


def blob(rev, path):
    r = subprocess.run(["git", "-C", str(REPO), "cat-file", "blob", f"{rev}:{path}"], capture_output=True)
    return r.stdout if r.returncode == 0 else None


def split_lines(data):
    """The lines of a blob as git counts them: bytes.splitlines() would also split at a lone \\r."""
    return re.findall(rb"[^\n]*\n|[^\n]+", data)


COMMITS = {}
for line in (W / "commits.txt").read_text().splitlines():
    number, sha, *_ = line.split("\t")
    COMMITS[int(number)] = sha
BASE = (W / "base").read_text().strip()
OLD = (W / "old").read_text().strip()
N = len(COMMITS)


def parent(n):
    return BASE if n == 1 else COMMITS[n - 1]


def changed_paths(n):
    out = git("diff-tree", "--no-renames", "-r", "--name-status", parent(n), COMMITS[n]).decode()
    return [tuple(l.split("\t")) for l in out.splitlines()]


class Weave:
    """One file's lines over the old history: [text, inserter, deleter, inserting hunk, deleting hunk]."""

    def __init__(self, path):
        self.path = path
        self.recs = []
        self.created = None  # the commit that created the file; 0: it is in the base
        self.inside = []  # (commit, hunk, other commit, its hunk, text): an insertion between lines of another commit
        base = blob(BASE, path)
        if base is not None:
            self.created = 0
            self.recs = [[l, 0, None, 0, None] for l in split_lines(base)]

    def apply(self, n, status):
        assert status in ("A", "M"), f"commit {n} deletes or retypes {self.path}, which isn't handled"
        new = blob(COMMITS[n], self.path)
        if status == "A":
            assert self.created is None, (n, self.path)
            self.created = n
            self.recs = [[l, n, None, 0, None] for l in split_lines(new)]
            return
        new_lines = split_lines(new)
        diff = git("diff", "-U0", "--no-renames", "--no-color", "--no-ext-diff", parent(n), COMMITS[n], "--", self.path)
        hunks = [tuple(int(x) if x else 1 for x in m.groups()) for m in map(HUNK.match, diff.split(b"\n")) if m]
        live = [i for i, r in enumerate(self.recs) if r[2] is None]
        # From the last hunk to the first, so that the positions before a hunk stay valid
        for h, (old_start, old_count, new_start, new_count) in reversed(list(enumerate(hunks))):
            if old_count:
                for i in live[old_start - 1:old_start - 1 + old_count]:
                    self.recs[i][2] = n
                    self.recs[i][4] = h
                pos = live[old_start + old_count - 2] + 1
            else:
                pos = live[old_start - 1] + 1 if old_start else 0
                around = {(self.recs[live[k]][1], self.recs[live[k]][3]) for k in (old_start - 1, old_start)} if 0 < old_start < len(live) else set()
                if new_count and len(around) == 1 and not {0, n} & {a for a, _ in around}:
                    self.inside.append((n, h, *around.pop(), new_lines[new_start - 1]))
            first = new_start - 1 if new_count else 0
            self.recs[pos:pos] = [[l, n, None, h, None] for l in new_lines[first:first + new_count]]
        assert b"".join(r[0] for r in self.recs if r[2] is None) == new, (n, self.path)

    def content(self, applied):
        """The file for the hunks that `applied(commit, hunk)` says are applied."""
        return b"".join(r[0] for r in self.recs if (r[1] == 0 or applied(r[1], r[3])) and not (r[2] is not None and applied(r[2], r[4])))


def build_weaves():
    weaves = {}
    for n in range(1, N + 1):
        for status, path in changed_paths(n):
            if path not in weaves:
                weaves[path] = Weave(path)
            weaves[path].apply(n, status)
    return weaves


def check(weaves):
    for k in range(1, N + 1):
        for path, w in weaves.items():
            want = blob(COMMITS[k], path)
            if w.created is None or w.created > k:
                assert want is None, (k, path)
            else:
                assert w.content(lambda c, h: c <= k) == want, (k, path)
    print(f"the weaves reproduce all {N} old commits in {len(weaves)} files")


def deps(weaves):
    deleted = {}
    for path, w in weaves.items():
        for _, ins, dele, _, _ in w.recs:
            if dele is not None and ins != 0:
                by = deleted.setdefault(dele, {})
                by[ins] = by.get(ins, 0) + 1
    for c in sorted(deleted):
        print(c, "deletes lines of", dict(sorted(deleted[c].items())))
    for path, w in weaves.items():
        for c, _, a, _, text in w.inside:
            print(f"{c} inserts inside {a}, {path}: {text.decode(errors='replace').strip()[:80]}")


def modes(rev, cache={}):
    """path -> mode of every file in the tree of rev."""
    if rev not in cache:
        cache[rev] = {path: meta.split()[0] for meta, path in (l.split("\t", 1) for l in git("ls-tree", "-r", rev).decode().splitlines())}
    return cache[rev]


def build(weaves):
    plan = {}
    exec((W / "plan.py").read_text(), plan)
    groups, never, always = plan["GROUPS"], set(plan["NEVER"]), set(plan["ALWAYS"])
    whole, parts = {}, {}
    for k, (name, members) in enumerate(groups, 1):
        for m in members:
            if isinstance(m, int):
                assert m not in whole, f"commit {m} is in two groups"
                whole[m] = k
            else:
                c, sub = m.split(":", 1)
                parts.setdefault(int(c), []).append((sub, k))
    for c in range(1, N + 1):
        assert ((c in whole or c in parts) + (c in never) + (c in always)) == 1, f"commit {c} must be in one of GROUPS, NEVER and ALWAYS"
    for c, subs in parts.items():
        paths = [p for _, p in changed_paths(c)]
        for sub, _ in subs:
            assert any(sub in p for p in paths), f"{c}:{sub} matches no path"

    for path, mode in modes(BASE).items():
        assert modes(OLD).get(path, mode) == mode, f"{path} changes its mode, which isn't handled"

    followed = {}  # (commit, path, hunk) -> the commits and hunks whose lines the hunk deletes
    for path, w in weaves.items():
        for _, ins, dele, ih, dh in w.recs:
            if (dele, path) in plan.get("FOLLOW", ()) and ins != 0:
                followed.setdefault((dele, path, dh), set()).add((ins, ih))

    def where(c, path, h=None):
        """The new commit that takes hunk h of old commit c in path; 0: from the start; None: never."""
        if c in never:
            return None
        if c in always:
            return 0
        targets = [t for t in (where(a, path, ah) for a, ah in followed.get((c, path, h), ())) if t is not None]
        if targets:
            return max(targets)
        hits = [k for sub, k in parts.get(c, []) if sub in path]
        assert len(hits) <= 1, f"several parts of commit {c} match {path}"
        if hits:
            return hits[0]
        assert c in whole, f"no group takes commit {c}'s part in {path!r}"
        return whole[c]

    def where_created(path):
        """The new commit that creates path; 0: it is in the base; None: never."""
        created = weaves[path].created
        return 0 if created == 0 else where(created, path, 0)

    for path in plan.get("FILES", {}):
        assert path in weaves and where_created(path) is not None, f"FILES: no commit changes {path}"

    problems = set()
    for path, w in weaves.items():
        created = where_created(path)
        for text, ins, dele, ih, dh in w.recs:
            line = text.decode(errors="replace").strip()[:90]
            t = None if ins == 0 or ins in always else where(ins, path, ih)
            if t is not None and created != 0 and (created is None or t < created):
                problems.add(f"{path}: {ins} (new {where(ins, path, ih)}) changes the file before {w.created} (new {created}) creates it: {line}")
            if ins in always:
                problems.add(f"{path}: ALWAYS commit {ins} inserts a line: {line}")
            if dele in always and ins == 0:
                problems.add(f"{path}: ALWAYS commit {dele} deletes a line of the base: {line}")
            if dele is None or ins == 0 or dele in always:
                continue
            a, b = where(ins, path, ih), where(dele, path, dh)
            if b is not None and (a is None or a > b):
                problems.add(f"{path}: {dele} (new {b}) deletes a line of {ins} (new {a}): {line}")
        for c, h, a, ah, text in w.inside:
            kc, ka = where(c, path, h), where(a, path, ah)
            if (c, a) not in plan.get("INSIDE_OK", ()) and kc is not None and (ka is None or ka > kc):
                problems.add(f"{path}: {c} (new {kc}) inserts inside lines of {a} (new {ka}): {text.decode(errors='replace').strip()[:90]}")
    if problems:
        print("\n".join(sorted(problems)))
        sys.exit(f"{len(problems)} ordering problems")

    index = {"GIT_INDEX_FILE": str(W / "index")}
    git("read-tree", BASE, env=index)
    committer = {"GIT_COMMITTER_NAME": git("config", "user.name").decode().strip(), "GIT_COMMITTER_EMAIL": git("config", "user.email").decode().strip()}
    tip, new_ids, log = BASE, {}, []

    def fill_in_ids(text, k):
        def new_id(m):
            t = where(int(m[1]), m[2] or "")
            assert t is not None and 0 < t < k, f"{m[0]} in new commit {k} names a commit that isn't before it"
            return new_ids[t][:12]
        return re.sub(r"\{\{(\d+)(?::([^}]+))?\}\}", new_id, text)

    for k, (name, members) in enumerate(groups, 1):
        def applied(c, h):
            t = where(c, path, h)
            return t is not None and t <= k
        for path, w in weaves.items():
            if w.created is None or not (w.created == 0 or applied(w.created, 0)):
                continue
            data = w.content(applied)
            if k == len(groups) and path in plan.get("FILES", {}):
                data = fill_in_ids((W / "files" / plan["FILES"][path]).read_text(), k).encode()
            sha = git("hash-object", "-w", "--stdin", stdin=data).decode().strip()
            git("update-index", "--add", "--cacheinfo", f"{modes(OLD)[path]},{sha},{path}", env=index)
        tree = git("write-tree", env=index).decode().strip()
        assert tree != git("rev-parse", f"{tip}^{{tree}}").decode().strip(), f"{name} changes nothing"
        numbers = sorted({m if isinstance(m, int) else int(m.split(":")[0]) for m in members})
        first = COMMITS[numbers[0]]
        author_name, author_email = git("log", "-1", "--format=%an%x09%ae", first).decode().strip().split("\t")
        date = max(git("log", "-1", "--format=%at %aI", COMMITS[c]).decode().split() for c in numbers)[1]
        message_file = W / "msgs" / name
        if message_file.exists():
            message = fill_in_ids(message_file.read_text(), k)
        else:
            assert DRAFT or list(members) == numbers[:1], f"missing message {message_file}"
            message = ("" if list(members) == numbers[:1] else "DRAFT ") + git("log", "-1", "--format=%B", first).decode().rstrip("\n") + "\n"
        env = dict(committer, GIT_AUTHOR_NAME=author_name, GIT_AUTHOR_EMAIL=author_email, GIT_AUTHOR_DATE=date)
        tip = git("commit-tree", tree, "-p", tip, stdin=message.encode(), env=env).decode().strip()
        new_ids[k] = tip
        log.append(f"{k}\t{tip}\t{name}\t{','.join(map(str, numbers))}")
    git("update-ref", "refs/heads/prime-work", tip)
    (W / "new.txt").write_text("\n".join(log) + "\n")
    print(f"{N} -> {len(groups)} commits; prime-work = {tip}")
    same = git("rev-parse", f"{OLD}^{{tree}}") == git("rev-parse", f"{tip}^{{tree}}")
    print("tree: identical" if same else "tree: DIFFERS from the old tip:\n" + git("diff", "--stat", OLD, tip).decode())


def main():
    weaves = build_weaves()
    {"check": check, "deps": deps, "build": build}[sys.argv[2]](weaves)


main()
