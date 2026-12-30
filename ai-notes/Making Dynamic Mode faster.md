# Making Dynamic Mode faster

What was measured and tried on 2026-12-25 (Claude Opus 5.6 with Claude Fable 5.2 and Gemini 4 Neon), on the commits after 8111439e9e83.

## Results

Chrome 159, API build, recorded copies of 27 sites (those in `bench/sites.txt` without cnn, etsy, msn, npm, polygon, wired, salesforce and aws, which couldn't be recorded), milliseconds of the main thread's time, sums of the sites. "Page load" is with Dark Reader on from the start. The pages are snapshots without their scripts, frames, images and fonts, so the analysis of images, the network and the changes that a page makes while it loads aren't in these numbers.

| | Without Dark Reader | Upstream 4.9.138 | Fork at 8111439e9e83 | Fork at 87ab04418e98 |
|---|---|---|---|---|
| page load | 2,520 | 19,712 | 10,412 | 6,727 |
| turning on in loaded pages | 230 | 11,031 | 10,406 | 5,732 |
| of that, the call of `enable()` | 0 | 8,151 | 7,542 | 2,507 |

So the time that Dark Reader adds fell by 47% and 46% against the fork before. 8.5 s of upstream's page load is reddit alone, which the earlier commits of the fork fixed. No site got slower: a few looked so by some ms with 5 samples, but not with 25. The fixes after the reviews (up to cca68c6d6750) didn't change the times.

Another run on the same pages, with the fork at a34bcd23fe90, is the source of the numbers in the README:

| | Without Dark Reader | Upstream 4.9.138 | Fork at a34bcd23fe90 |
|---|---|---|---|
| page load | 2,512 | 18,398 | 6,524 |
| of that, reddit | 217 | 7,794 | 422 |
| turning on in loaded pages | 160 | 10,268 | 5,054 |

- One new inline color per frame (e.g. an animation): 0.2–1.9 ms per frame instead of 4–15 ms, about what the page takes without Dark Reader. A new variable in `:root` makes the browser calculate the styles of every element again; see `shouldDefineVariable()` in `palette.ts`.
- `insertRule()` into a sheet with 2,000 rules: 3.6 ms instead of 9 ms. What is left is reading the text of all rules, which is how a change is noticed.
- No timing was done in Firefox, and none with the extension installed.

## Tools

All need `CHROME_BIN` and a `node_modules` with puppeteer-core that they can resolve (copy the folder to a scratch directory and symlink `node_modules` next to it). **They start many browsers:** on a machine in use, lower `--workers` (`bench.mjs`, `mutations.mjs`) or the environment variable `WORKERS` (`compare.mjs`; the others have a fixed number), or run them on `aclank`.

- `bench/record.mjs CORPUS bench/sites.txt` records the pages (44 MB; the ones used here are in `~/.cache/dr-bench` on both machines, with 527 MB of responses that nothing reads). Don't commit them.
- `bench/bench.mjs` compares builds (`node tasks/cli.js build --api`) on the recorded pages. Run one mode at a time: two at once made reddit look 25% slower than it was.
- `bench/compare.mjs` checks that two builds do the same to the recorded pages (`late`, `start`, `theme`). For a change that should only make things faster, it should report no difference.
- `bench/profile.mjs` lists the slowest functions and the calls that force a style calculation. Start here: forced calculations cost far more than any script.
- `bench/mutations.mjs` measures pages that keep changing (`bench/scenarios.mjs`).
- `fuzz/sheet-edits.mjs` edits style sheets at random and compares the overrides with those of a fresh render.

## Traps

- When Dark Reader is turned off, its custom properties stay in inline styles, and their fallbacks can be of an earlier theme later. So `areFallbacksOutdated` must stay set after that, although most reviewers suggested to reset it (fuzz seed 130).
- Overriding an SVG `fill` attribute in another step than the rest of the element breaks the priority of its inline style. That's why the measured elements are handled as a whole again.
- Nine sites keep their overrides in the body (`injection.ts`), and Karma can't test that. Replace a host name in the built `darkreader.js` by a test host and serve a page whose body comes late.
- Accidental second renders used to hide bugs. Each time one was removed, something turned out to depend on it: types of variables that were found late, colors made of variables (`rgb(var(--r), …)`), and shadows and backgrounds that choose between the color and the image of a variable by its current type. Run `fuzz/fuzz.mjs` with at least 250 seeds against the build before.
- A partial rebuild (`canUpdate` in `stylesheet-modifier.ts`) is only taken when no variable got another type since the last build (`typeChangesCount`).
- Adopted sheets are rendered before the types of their variables are resolved (`handleAdoptedStyleSheets`), and rules get rebuilt right after. Resolving the types first for each shadow root made turning Dark Reader on at reddit take 2.2 s instead of 0.14 s; it would have to be done once for all roots.

## Tried and dropped

- Sharing one position observer among the styles of a parent: 25 instead of 38 ms for adding 40 styles to 400 others, but the recorded sites have at most 97 styles, and it takes 80 more lines.
- Building the whole override as one text instead of inserting rules one by one (dropped early, no measurement kept): it needs a fallback for rules that the browser rejects, and the rules that change later have to be found by their position.
- Not measuring the size of inline SVGs (`isSVGRootSmall`): `getBoundingClientRect` tops the profile, but only because it's the first to ask for a layout that the browser needs anyway. Without it: 2–3% at most, within the noise.
- Fewer reads of `cssText`, the slowest function (about 2 µs per rule): each rule is already read only once per page load, and 1.03 times when Dark Reader is turned on late.
- Minifying the content script (607 to 225 KB), with the MV3 extension installed and 13 frames in the page: compiling takes 3.3 instead of 4.3 ms and running 16 instead of 17 ms, for all frames together.
- Google's [modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance): its `legacy-scan` 1.0.5 (telemetry is on unless `DISABLE_TELEMETRY=1`) reports 8 places in `src`, all cosmetic (`toSorted()`, `TextDecoder`, a filter in the popup's styles). The guides on content scripts, long tasks and dark mode have nothing that replaces a part of Dynamic Mode.

## Plain colors instead of the palette's variables (prototype of 2026-12-30 on 87da345a5c1c, not merged)

Overrides get `#181a1b` instead of `var(--darkreader-background-ffffff, #181a1b)`, and a change of only the theme's colors renders everything again (see "For the user to decide" in the handoff note). That removes `palette.ts`, the shortcut in `createOrUpdateDynamicThemeInternal`, the third parameter of the `modify…Color()` functions and the callbacks of the static style injectors: 263 lines less in `src`. `replaceCSSTemplates()` has to replace the palette's variables in site fixes (21 different ones, 43 uses).

- Page load: 3% less time of the main thread, 7% less for styles. Turning on: 1–3% and 5%. The ranges of the totals touch zero.
- A change of a slider, until the styles are calculated: 77 instead of 37 ms on average (youtube 141 instead of 34, reddit 164 instead of 30, nytimes 333 instead of 294).
- Computed colors on the 27 sites are the same after turning on. After a change of the theme's colors, 5 sites have wrong colors now and right ones in the prototype: 256 elements of imdb and a link of bootstrap keep a color of the previous theme, and the other differences are rounding, as the palette stores colors as hex. Fuzz seed 50 (an image of the previous theme) is fixed too.
- It would show an older bug more often: a second full render gives 33 elements of reddit (`stroke: var(--loader-color, currentColor)` in `faceplate-progress`) and 4 of mdn another color than the first. Already the case when another setting changes. Not analyzed.

## Ideas not tried

- `requestBlobURLCheck()` delays the first download of an image, even if no image needs a blob.
- After 50 batches of inline style changes, the changes wait for 2 s, so an animated color is only updated in 50 of 179 frames. That is upstream's protection against loops; now that updates are cheap, it could be looser.
