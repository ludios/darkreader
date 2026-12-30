# Handoff after the GPT-6.3 Astra review of the fork

On 2026-12-12, GPT-6.3 Astra (reasoning effort high) reviewed all the commits that the fork had then. The full review, with failure scenarios and suggested fixes, is in `ai-code-reviews/2026-12-12-gpt-6.3-astra.md` (untracked; Astra's working log is next to it). Finding numbers below are the review's.

Later that day, the fork's 86 commits were regrouped into 38 without changing the code: every fix went into the commit that it fixes, so one id below can stand for several fixes. On 2026-12-22 the fork was rebased onto upstream's 4.9.138 (ea142c7a5029) without conflicts, and the ids below are those of the rebased commits; the history before that is the branch `prime-before-rebase-20261222` (b51a384619eb). The history before the regrouping is the branch `prime-before-squash-2026-12-12` (358d57da35f5). The Astra review (of 953dc3db6c79 … 3a5a579c1e15), the reviews in `~/.ai-code-reviews` and the session files name the old commits; `git log --format='%h %s' prime-before-squash-2026-12-12` finds them by subject. The messages of the old history's first two commits hold the ChatGPT 5.6 Sol conversation that started the fork.

## Done by the first session

- 5: `inline-style` `flush()` takes the observer's undelivered records (`takeRecords()`) before handling a re-watched root's changes (6f1a4c944c66). Reviewers worried that this re-handles Dark Reader's own writes from the full update's rescan; measured in Karma with 100 inline-styled elements on sepia and dark-to-light changes: `flush()` collected 0–2 elements, so no filter was added.
- 6: `stylesheet-modifier` queues one async task per rule to rebuild, deduplicated by `rulesToRebuild`; each rule keeps the CSS rule it inserted, and `rebuildRule` finds its current index (fast path: saved index; fallback: `indexOf`; gone: skip), because after the page deletes an override rule, the saved indices delete the neighbours' overrides (bce5baab7e04).
- 8: not fixed. Cancelling the throttled frame when the pause starts (old history: f4aa15237d9b, reverted by 3b16ff943b0b) left the changes collected before the pause unthemed for 2 s (e.g. 60 inline colors set in separate microtasks of one task), while the bug only costs one extra handling in that frame. A better fix would count pause attempts per frame instead of per mutation batch.
- 18: meta-theme-color test hooks moved inside their `describe` (75e6e468fb81).
- 15: the test of sheet owners that aren't connected uses 257 disconnected roots and attaches only the first (1d4cd528b721). It only covers same-world setups (Karma, API build), not finding 2.
- 16: `waitFor()` in `shadow-dom.tests.ts` asserts its condition when it gives up, and the disabling test checks the root got its override first (83d69b5d03ee).
- 19: `initialVarTypes` removed (ff4bc6f1e5c5).

Codex and Claude reviewed these as 8a3ef236dfc5..5fee75119a45 (ids from before messages were reworded); the reviews are in `~/.ai-code-reviews/*/3a5a579c1e150c90fe6377233072638ca95537eb..5fee75119a4572974c5f7e20ae34811fd5654630`.

## Done by the second session

The user chose the fixes of 1 and 2. The fixes have tests that were seen failing without them (not: 20, the order of the parts of a rule's key, the parents' keys of a pass that threw, the comparison of `ignoreImageAnalysis` lists); "extension" below means the tests in `tests/browser/e2e/shadow-dom.tests.ts`, run in Chrome (MV3) and Firefox with the extension installed (see `ai-notes/How to test Dynamic Mode changes.md`).

- 1: the rule key covers the whole chain of ancestors, and the parent of an override comes from the current rule (285ec5bb2d0d). Upstream has the bug for `<style>` elements too: of `.one { & .child {…} } .two { & .child {…} }` only the first gets an override. Still the same key: rules that are only grouped differently, which matters when an anonymous `@layer` is split in two.
- 2 and 11: the proxy holds the owners of adopted sheets weakly and never forgets a live one (1d4cd528b721; where `WeakRef` is missing, Chromium 73–83, the references are strong and forget the owners that are not connected, as upstream does: 19a4e2194405); Dynamic Mode tells the proxy which nodes it rendered with `__darkreader__watchAdoptedStyleSheets` (c506956a950f), as the proxy only knows what the page did while the proxy existed, and it is created anew with every theme; sheet changes are reported to owners that are not connected (60383d4ad892); the page setting the same sheets again, which drops the overrides, is reported (abcf5153d764), also when Dark Reader put the override back while the root was detached, as the setter reads the node's list right before the page replaces it (be0a1408d1ca; the watch event of a detached root doesn't get to the proxy's listener on `document`). Extension tests for all but the third. Upstream fails three of them: a sheet changed while its only root was detached, a sheet changed after Dark Reader was turned off and on, the same sheets set again.
- 3: 0432cf1744d3.
- 4: `CSS.supports('all', content)` tells the values that only declarations take (0af03a886946). Checked against Firefox 162 with the meta pref on, including `revert-rule`, `env()` and an escaped parenthesis.
- 7: forgetting a root removes the `data-darkreader-inline-*` attributes (83d69b5d03ee). The inline custom properties stay; so do the SVG inversion marker and its cache, as an SVG logo is analyzed once anyway.
- 9: 08c22b3e9af7. For adopted sheets the modifier only runs again after a sheet change or with a new theme object (`renderedSources` in `adopted-style-manger.ts`), which every update in the extension and the API brings.
- 10: a page flags its color scheme only when that is the only one it declares (the same commit as 4). Still missed with the pref off: a change of "Website appearance" to the scheme that all open pages declare.
- 12: forgetting a root destroys the managers of all its links (the same commit as 7); a connected link or style that becomes unmanageable, e.g. `rel` changed, was only handled when disabled (018694843edb).
- 13: e400c43d5c70: in the same world as the proxy (API build, Karma), a full theme update read the rules of a sheet shared by N roots N+1 times.
- 20: c0b398a1800a.
- From the follow-up reviews: `btoa()` on an SVG logo with a character outside of Latin-1 threw and stopped the creation of the theme before the page was watched (6e91406e70f4); `setProperty()` on rules inserted after adoption or inside groups (641c35844248, which also drops the pass over all rules at every adoption); on Firefox, the rules of adopted sheets inside `@supports`, `@layer` and `@container` were never themed, as `instanceof` fails for rules from the page's world (b7781ec46165, extension test).

- From the third review, committed after the regrouping and not reviewed again: a `@container` rule with a list of conditions (`@container (a), (b) {…}`) has an empty `containerName` and `containerQuery`, so the override got `@container  {}`, which threw and left the whole sheet without an override, in upstream too; `conditionText` has the list (ed80fe54e087). On Firefox without the proxy, the polling of adopted sheets missed a declaration added to their only rule, as `instanceof CSSStyleRule` fails for a rule from the page's world (e1f9e05ad339; checked with the extension on a page whose CSP blocks the proxy, see the testing note for why that test isn't in the suite). The class name of a rule is only read for rules that aren't `instanceof CSSRule`, i.e. from the page's world (4cf13124d521). Comments (abf5f36cc943) and a test's bound (bfed632f1322).

Codex and Claude reviewed these as f4b849eeeabb..d861ba4f2c1f, 5e4813fe50f4..232f88c21cde and 49dc68ce151c..1c42fb674c9f (old ids, some from before messages were reworded); the reviews are in `~/.ai-code-reviews/*/RANGE`.

## Done after the rebase onto 4.9.138 (2026-12-22)

The earlier commits were checked again by reading them and their reviews, by all test suites, and by random edits (`ai-notes/fuzz/`, see the testing note). No regression against upstream turned up. Number of seeds with problems, of 1–72, in Chrome 159:

| | Upstream ea142c7a5029 | Fork at 57e8dd9c7689, before the fixes below |
|---|---|---|
| stale after the edits | 39 | 12 |
| wrong after turning Dark Reader off and on | 10 | 0 |
| something left or wrong when turned off | 72 | 0 |
| uncaught errors | 4 | 0 |

Fixed, all of them bugs that upstream has too:

- d9008cfb5b90: inline colors that no style sheet uses kept the previous theme after a theme change.
- b3e2424108be (replaces bcd7d3201dfa): a variable whose type becomes known after a theme change got the previous theme.
- baccf9628f10: inverted elements and the theme-color didn't follow the sliders of the popup. (40d641619853 fixes a mistake of this commit: it also changed locked pages.)
- c97108668dd0, ddb21b717595, 159a5d3f762c, ed3b6e831438: the theme-color, when the page had changed it before an update, adds it late, or has one for each color scheme. A change by the page is only noticed at the next update of the theme.
- 0f01fe1116e7: SVG logos after a change between dark and light.
- 614ba7971eb4: when the page removed the `darkreader--variables` style, it was put back without the palette.

The reviews of the first three (`~/.ai-code-reviews/*/57e8dd9c7689*..f8e2844e6be4*`) name the ids from before their messages were corrected.

### Still stale after random edits

On 2026-12-22, of the seeds 1–90 and 201–300, 11 were stale, 3 of them also after turning Dark Reader off and on (239, 243, 294); nothing was left when it was turned off, and there were no errors. On 2026-12-25 (cca68c6d6750), of the seeds 1–250, 16 are stale, 5 of them also after turning it off and on, without errors; the fork before that day has all of these too. "The late page" is the one where Dark Reader is turned on at the end.

- 50: an image keeps the previous theme after the shortcut for changes of only the colors (see "For the user to decide"). Upstream too.
- 59, 72: upstream's design. While Dark Reader is on, the types of a variable only ever grow (`VariablesStore`), so a page that once used a variable as a background keeps that override; the late page doesn't have it.
- 254, only in the fork: an image in an adopted sheet waits until its selector matches in `document`, not in the shadow roots that adopted the sheet (`getSheetScope` returns null for constructed sheets). Upstream never themes this image, not even in the late page.
- 233: a host is moved and the theme fully updated in the same task, which drops the pending mutation records. Upstream too; very rare.
- Since the work on speed (2026-12-25), 72 and 137 are fixed, and 268 is reported because the late page is wrong there: it resolves variables that are defined twice in another order.
- 239, 243, 278, 289, 294 (the same elements in upstream) and 202 (other elements in upstream): not analyzed.

## Not done, and why

- 8: see above; nobody tried counting pause attempts per frame.
- 14 and 17: the initial async declaration that a type change leaves in the rule has the same property as its replacement, so CSSOM keeps only one, and until the replacement resolves the old value keeps the image visible; removing it would make the image flicker. Both values come from the same variable declaration, so they are the same.
- A reviewer's claim that the sync style's position watcher rebuilds with the theme of the first render: true, and with that render's rules too, which does show. Fixed in 5daccb104e83.

## For the user to decide

- The shortcut for changes of only the colors (`onlyColorsChanged` in `index.ts`): measured on 2026-12-30, better kept, see "Removing the palette or its shortcut" in `Making Dynamic Mode faster.md`. Filtered images still stay at the previous theme (seed 50). After a change from brightness A to B by the shortcut and back to A together with another setting, the caches still match A, so site fixes that use the palette's variables lose their colors.
- SVG logos (`inline-style.ts` `analyzeSVGAsImage`): `svg.outerHTML` is HTML serialization, so an inline SVG without an explicit `xmlns`, or with `&nbsp;`, fails to load as an image and is never analyzed (and its other inline colors are skipped). `new XMLSerializer().serializeToString(svg)` fixes both (three reviewers reproduced it), but then many more logos get analyzed and possibly inverted.
- Firefox color scheme: `browser.browserSettings.overrideContentColorScheme` (needs the `browserSettings` permission) would give the background the "Website appearance" setting directly. Cheaper: a document that once matched the scheme it doesn't declare has shown that its meta has no effect, so its later reports could all be taken.

## Open, from the reviews (older problems, unverified unless noted)

- A second full render gives other colors than the first: 33 circles in `faceplate-progress` on reddit (`stroke: var(--loader-color, currentColor)`, seen with `{brightness: 80, textStroke: 0.1}` after `{}`) and 4 elements in a shadow root on mdn (`compare.mjs … theme`). Not analyzed.
- From the reviews of 5061a1b191f7 (`~/.ai-code-reviews/*/5061a1b191f7*`), reproduced by a reviewer: `exportGeneratedCSS()` gives the previous colors after a change of the brightness; `enable({immediateModify: true})` throws when there is no body yet; the size of an inline SVG is cached, also after it grows or a child moves to another SVG.
- From the reviews of 3c48bb1cfd5e (`~/.ai-code-reviews/*/3c48bb1cfd5e*`), shadows: comments in the value, `VAR()`, `2px#fff`, `drop-shadow()`, `text-shadow` with variables or in inline styles.
- Constructed colors (`rgb(var(--r), …)`) take the last definition of a variable in any style sheet, whichever selector it has, and since 09d3ca4e9e91 rendered rules follow it too. Tailwind 3 is the common case: `--tw-bg-opacity` is defined by many classes. Taking the definition of the same rule first isn't right either (`.bg-black.bg-opacity-50`); keeping the variable in the override would be. The values of a removed style sheet stay.
- Proxy, cost: every change of an adopted sheet dispatches an event to each live owner, also to detached ones that Dark Reader never handled or has forgotten (think of a pool of detached components sharing a sheet that gets `insertRule()` often); three reviewers suggest reporting only to the nodes that a manager registered. In the same world as the proxy (API build), a render sets the list once per source, and the proxy compares every intermediate list.
- `handleArrayChange` resets `renderedSources` also for a change of the list that the proxy reported, which says nothing about the sheets' contents, so a page that sets the same sheets again costs a pass over that node's sheets each time.
- Without the proxy (Firefox, CSP), the polling doesn't see the page setting the same sheets again (the overrides aren't counted), nor a rule replaced by another.
- `modifySheet` saves `prevRuleKeys` and `prevFilterKey` before building the override, so after a build that threw, the same rules and theme return early and the override stays partial; `index.ts` installs a manager's watchers after its first render, so a first render that throws leaves the node unwatched.
- Adopted sheets: the override of an anonymous `@layer` is a new anonymous layer that comes after all the source's layers, so it beats a later named layer (reproduced by reviewers; reachable on Firefox since b7781ec46165); the override ignores the source sheet's `media` and `disabled`; a sheet repeated in the list (`[a, b, a]`) gets its override after the first occurrence only; relative URLs are resolved against `location.origin`, not the document's base URL (`modify-css.ts`).
- The proxy's `replace()` wrapper calls `.then()` without a rejection handler, so a `replace()` that rejects gives an `unhandledrejection` even when the page handles its own promise.
- `div { all: revert; --color: pink }`: the modifier skips the whole rule, with the custom property that other rules may use.
- A simplification to try: a reviewer's scratch variant read the adopted sheets on Firefox through Xray wrappers again (`XPCNativeWrapper`), keeping `wrappedJSObject` for the writes; then `instanceof` works for every rule check and the class name check of b7781ec46165 isn't needed. Not tried here.
- Proxy, changes that it doesn't see: an assignment to an index of `adoptedStyleSheets` (only `length` is watched; reproduced by a reviewer in both extensions); `insertRule()`/`deleteRule()` on a group or nested rule; `rule.style.color = …`, `style.cssText = …`, `selectorText`, `media.mediaText`, `sheet.disabled`; `setProperty()` on the rules of ordinary `<style>` sheets; a sheet adopted while its `replace()` is pending (Firefox); the watch event stopped by a page listener before it reaches `document`.
- Modifier: `@scope`, `@keyframes`, `CSSNestedDeclarations` (declarations after a nested rule) and `@page :first` (taken for a style rule by its `selectorText`, can throw on insert) aren't handled; a namespaced selector (`svg|circle`) throws on insert and stops the rest of the sheet; rules of the same text in two `@import`ed sheets share cached modifications (URLs resolved for the first); cached modifiers keep the rule object they were made for.
- Images: the filter selectors registered for cross-origin images (`mediaFilterSelectors`) stay after `ignoreImageAnalysis` changes; image selectors of nested rules (`& > .child`) and of adopted sheets are looked up in the document; `image.ts:72` has another `btoa()` that throws on non-Latin-1 text (inside a promise).
- Inline styles: an element removed, changed and added again in a connected tree keeps its old override (the same as 7, but upstream); shorthand overrides aren't removed (`unsetProps` only has the longhands); a failed SVG analysis is never retried.
- A style manager destroyed during a chain of `@import`s still fetches the rest; `cleanDynamicThemeCache()` pauses managers without destroying them, so a pending import can render afterwards; an older, longer import response can replace a newer copy (`corsCopiesTextLengths`).
- Nine upstream test files in `tests/inject/dynamic/` have top-level `beforeEach`/`afterEach`, which run around every spec of the run; other new tests assert `data-darkreader-inline-color` and `.darkreader--sync`, which the Plus build may not produce.
- From the reviews of 2026-12-22: a changed `ignoreInlineStyle` isn't applied to inline styles that are cached; the cache of inline values mixes backgrounds with and without a mask; a new filtered image can revoke a blob URL that an older rule uses; `exportGeneratedCSS` leaves out the values of the palette; the fallbacks of palette variables round the alpha (.504 gives 0.51); the automatic selection color and an equal page color share one palette entry; a deferred inline background can come back after the page removed it; theme-color elements that the page replaces while Dark Reader is on aren't watched.
- A simplification: `getThemeKey` exists twice, in `inline-style.ts` and `stylesheet-modifier.ts`.

## How the fixes were checked

- Each new or changed test was first run in a `git clone --shared` copy (`/tmp/dr-base`, with `node_modules` symlinked) with only the test applied, to see it fail; for test-only changes, the code was mutated there instead (e.g. making `forgetShadowRoot` return early: `if ((root as any) !== 0) return;`, since `if (root)` narrows `root` to `never` and breaks the TS build).
- To run a single test file in Karma, temporarily change the `files` pattern in `tests/inject/karma.conf.js`; `console.log` in the code shows up in Karma's output.
- Karma takes about a minute in total (12–15 s of tests per browser). Jasmine's random order is on.
- A test expecting an error reported by the async queue (`setTimeout(() => { throw err; })`) can use `jasmine.spyOnGlobalErrorsAsync`.
- "should handle variables with background images" sometimes failed because its two images can be ready in different frames; it waits for both since 8184889c5471.
