# How to test Dynamic Mode changes

Pointers from the 2026-12 work on the review findings; the commands for the standard checks are in `AGENTS.md`.

## Seeing a new test fail without its fix

- Keep a scratch copy: `git clone --shared . /tmp/SCRATCH`, then `ln -s "$PWD/node_modules" /tmp/SCRATCH/node_modules`. Bring it to the main tree's HEAD with `git fetch -q MAIN prime && git reset -q --hard FETCH_HEAD`, and apply only the tests with `git -C MAIN diff -- tests | git apply`.
- Karma's echo server listens on the fixed port 9966 (`tests/inject/karma.conf.js`, `tests/inject/support/echo-client.ts`). Two Karma runs at once, even from different clones or sessions, fail with `EADDRINUSE` or "server shutting down", so change the port in the scratch copy.
- To run one file, change the `files` pattern in `tests/inject/karma.conf.js`. `console.log` in the code shows up in Karma's output.
- The debug build of the extension (used by `tests/browser`) checks types with looser options than all other builds, and code that narrows a union can fail only there: `npx tsc --noEmit -p src/tsconfig.json --strictNullChecks false --noImplicitAny false --noUnusedLocals false` should report nothing.
- All of this starts many browsers. When this machine is in use, run it on `aclank` (copy the scratch directory and `node_modules` there with `rsync`), a few test runs at a time.
- Jasmine runs the specs in random order, so a spec that leaves something behind breaks others only in some runs. Example: a `style` attribute left on `<body>` makes the specs with `ignoreInlineStyle: ['.']` throw, as `.` isn't a valid selector.

## Finding stale overrides with random edits

`ai-notes/fuzz/fuzz.mjs` makes random edits (style elements, adopted sheets, shadow roots, inline styles, variables, theme changes) in a page with Dark Reader on, and compares some computed styles (colors, `background-image`, `box-shadow`, `filter`) with the same page where Dark Reader was turned on only at the end. It also turns Dark Reader off, and off and on, and reports errors. On 2026-12-22 it found three bugs that the earlier reviews had missed (d9008cfb5b90, bcd7d3201dfa, baccf9628f10).

- `node tasks/cli.js build --api` in a scratch copy, then `CHROME_BIN=$(command -v google-chrome-stable) node ai-notes/fuzz/fuzz.mjs SCRATCH/darkreader.js 1-90 12 UPSTREAM/darkreader.js` (about a minute). With an upstream copy built the same way, it tells which of the problems upstream has with the same elements.
- `… fuzz.mjs SCRATCH/darkreader.js 59 min` finds the edits that make the styles stale and dumps the style sheets (up to a few minutes per seed).
- For a change that should only make things faster, compare with the build before it (as the last argument) with at least 250 seeds: seed 134 was the only one of 250 that showed a regression of the partial rebuild of overrides.
- `ai-notes/fuzz/sheet-edits.mjs` does the same for `insertRule()` and `deleteRule()` at random indices, and compares the text of the overrides.
- Tools that compare two builds on recorded pages of real sites, or measure them: see `ai-notes/Making Dynamic Mode faster.md`.
- What is wrong in both pages isn't found. It is the API build, so the proxy and Dynamic Mode share one world, and there are no images or style sheets from other servers.
- Expect some seeds to stay: see "Still stale after random edits" in the handoff note.

## Tests with the extension installed (`tests/browser`)

These are the only tests where Dynamic Mode (isolated world) and the stylesheet proxy (page's world) are in different worlds, as in the real extension; in Karma and the API build they share one, so Dark Reader's own `adoptedStyleSheets` updates go through the proxy there.

- They need a display: `Xvfb :97 -screen 0 1280x1024x24 -nolisten tcp &`, then `DISPLAY=:97`.
- With pnpm's `node_modules`, `tests/browser/environment.js` can't resolve `jest-environment-node`. In the scratch copy: `mkdir -p tests/browser/node_modules && ln -s MAIN/node_modules/.pnpm/jest-environment-node@*/node_modules/jest-environment-node tests/browser/node_modules/`.
- Chrome: `node tasks/cli.js build --debug --test --chrome-mv3`, then `DISPLAY=:97 npx jest --config=tests/browser/jest.config.chrome-mv3.mjs --runInBand tests/browser/e2e/shadow-dom.tests.ts` (seconds).
- Firefox: `node tasks/cli.js build --debug --test --firefox-mv2`, then the same with `jest.config.firefox.mjs` (about 3 minutes per file with Firefox 162). Nearly all of that is puppeteer waiting for an answer to `setViewport`, which never comes in Xvfb: with `defaultViewport: null` in the `launch()` of `launchFirefox()` (`environment.js`), the file takes 4 seconds, and all 12 files 35. Only do it in the scratch copy: the devtools page then sometimes gets a command before its editor is rendered (`textarea is null`, in one or two tests of `origin`, `fixes` or `devtools` in every full run so far). With the normal setup, all 12 files can run at once in 3 minutes, one `jest` per file, each under `bwrap` as below.
- To run Chrome and Firefox at the same time, start each under `bwrap --dev-bind / / --unshare-net --`, as the ports of the test servers are fixed.
- `backgroundUtils.changeSettings({enabled: false})` and back turns Dark Reader off and on, which removes the proxy and creates a new one.
- Without the proxy (Firefox): a page with `<meta http-equiv="Content-Security-Policy" content="script-src 'none'">` blocks the proxy's inline script, so Dynamic Mode polls the adopted sheets (`watchUsingRAF`); `pageUtils.evaluateScript` still works. Firefox reports the blocked script as a page error, and `environment.js` (`page.on('pageerror', …)`) then fails the suite with "Test suite failed to run" although all its tests pass, so such a test can't stay in the suite.
- The page can tell when Dark Reader has put an override back, by the length of `adoptedStyleSheets`, which both worlds share; a test that needs a step to happen within the 1–2 s before a removed root is forgotten can wait on that inside one `evaluateScript`.
- Worth a small script: reset the scratch copy to the main tree's HEAD, apply the main tree's diff (all of it, or only `tests/` to see a test fail), build, run.

## Seeing flashes of single frames

Tests that look at attributes or computed styles miss what the browser draws in between. `ai-notes/images/flashes.mjs` runs Firefox or Chrome on Xvfb, looks at its `-fbdir` file about every 5 ms (the `ffmpeg` here has no `x11grab`), and lists images that got white again after they were changed. With a busy page (last argument `5`), short flashes get longer, but can still be missing in half of the runs, so repeat it. eBay gives an automated Firefox its error page after a visit or two, so the tool shows a page that replaces images in the same way; its image pairs are in `~/.cache/dr-images/ebay-pairs` on xclank.

## Firefox preferences without the Windows VM

The local release Firefox takes the prefs that Nightly has on by default, so the `<meta name="color-scheme">` behavior can be checked here:

- Profile directory with a `user.js`: `layout.css.prefers-color-scheme.meta-tag.enabled` (true as in Nightly, false as in release 162), `ui.systemUsesDarkTheme` (1 or 0) and `layout.css.prefers-color-scheme.content-override` (0 dark, 1 light).
- `firefox --headless --no-remote --profile DIR --screenshot /tmp/shot.png file:///PAGE.html` loads one page and exits. The page reports `matchMedia(...)` results with a synchronous `XMLHttpRequest` to a small local HTTP server that logs the query string; a synchronous request is done before Firefox exits.
