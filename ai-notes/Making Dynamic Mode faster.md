# Making Dynamic Mode faster

What was measured and tried on 2026-12-25 (Claude Opus 5.6 with Claude Fable 5.2 and Gemini 4 Neon), on the commits after 8111439e9e83.

## Results

Chrome 159, API build, recorded copies of 27 sites (those in `bench/sites.txt` that could be recorded), milliseconds of the main thread's time, sums of the sites. "Page load" is with Dark Reader on from the start.

| | Without Dark Reader | Upstream 4.9.138 | Fork at 8111439e9e83 | Fork at 87ab04418e98 |
|---|---|---|---|---|
| page load | 2,520 | 19,712 | 10,412 | 6,727 |
| turning on in loaded pages | 230 | 11,031 | 10,406 | 5,732 |
| of that, the call of `enable()` | 0 | 8,151 | 7,542 | 2,507 |

So the time that Dark Reader adds fell by 47% and 46% against the fork before. 8.5 s of upstream's page load is reddit alone, which the earlier commits of the fork fixed. No site got slower: a few looked so by some ms with 5 samples, but not with 25.

- One new inline color per frame (e.g. an animation): 0.2–1.9 ms per frame instead of 4–15 ms, about what the page takes without Dark Reader. A new variable in `:root` makes the browser calculate the styles of every element again; see `shouldDefineVariable()` in `palette.ts`.
- `insertRule()` into a sheet with 2,000 rules: 3.6 ms instead of 9 ms. What is left is reading the text of all rules, which is how a change is noticed.
- No timing was done in Firefox, and none with the extension installed.

## Tools

All need `CHROME_BIN` and a `node_modules` with puppeteer-core that they can resolve (copy the folder to a scratch directory and symlink `node_modules` next to it). **They start many browsers:** keep `--workers` low on a machine in use, or run them on `aclank`.

- `bench/record.mjs CORPUS bench/sites.txt` records the pages (about 570 MB; the ones used here are in `~/.cache/dr-bench` on both machines). Don't commit them.
- `bench/bench.mjs` compares builds (`node tasks/cli.js build --api`) on the recorded pages. Run one mode at a time: two at once made reddit look 25% slower than it was.
- `bench/compare.mjs` checks that two builds do the same to the recorded pages (`late`, `start`, `theme`). For a change that should only make things faster, it should report no difference.
- `bench/profile.mjs` lists the slowest functions and the calls that force a style calculation. Start here: forced calculations cost far more than any script.
- `bench/mutations.mjs` measures pages that keep changing (`bench/scenarios.mjs`).
- `fuzz/sheet-edits.mjs` edits style sheets at random and compares the overrides with those of a fresh render.

## Traps

- Accidental second renders used to hide bugs. Each time one was removed, something turned out to depend on it: types of variables that were found late, colors made of variables (`rgb(var(--r), …)`), and shadows and backgrounds that choose between the color and the image of a variable by its current type. Run `fuzz/fuzz.mjs` with at least 250 seeds against the build before.
- A partial rebuild (`canUpdate` in `stylesheet-modifier.ts`) is only taken when no variable got another type since the last build (`typeChangesCount`).
- Adopted sheets are rendered before the types of their variables are resolved (`handleAdoptedStyleSheets`), and rules get rebuilt right after. Resolving the types first for each shadow root made turning Dark Reader on at reddit take 2.2 s instead of 0.14 s; it would have to be done once for all roots.

## Tried and dropped

- Sharing one position observer among the styles of a parent: 25 instead of 38 ms for adding 40 styles to 400 others, but the recorded sites have at most 97 styles, and it takes 80 more lines.
- Building the whole override as one text instead of inserting rules one by one (dropped early, no measurement kept): it needs a fallback for rules that the browser rejects, and the rules that change later have to be found by their position.

## Ideas not tried

- Without the shortcut for changes of only the colors (see "For the user to decide" in the handoff note), nothing but the site fixes would need the palette's variables, so `areFallbacksOutdated` and the registering of colors could go too.
- Parsing and compiling the content script takes 5–9 ms in each renderer process (Gemini's measurement); the release build isn't minified, and Dynamic Mode is loaded even where it isn't used.
- Chrome MV3: `TabManager` saves all tabs on every connect of a frame, without waiting for the next ones.
- `requestBlobURLCheck()` delays the first download of an image, even if no image needs a blob.
- After 50 batches of inline style changes, the changes wait for 2 s, so an animated color is only updated in 50 of 179 frames. That is upstream's protection against loops; now that updates are cheap, it could be looser.
