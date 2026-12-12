# Handoff after the GPT-6.3 Astra review of the fork

On 2026-12-12, GPT-6.3 Astra (reasoning effort high) reviewed all the commits that the fork had then. The full review, with failure scenarios and suggested fixes, is in `ai-code-reviews/2026-12-12-gpt-6.3-astra.md` (untracked; Astra's working log is next to it). Finding numbers below are the review's.

Later that day, the fork's 86 commits were regrouped into 38 without changing the code: every fix went into the commit that it fixes, so the commit ids below are those of the regrouped commits, and one id can stand for several fixes. The old history is the branch `prime-before-squash-2026-12-12` (358d57da35f5). The Astra review (of 953dc3db6c79 … 3a5a579c1e15), the reviews in `~/.ai-code-reviews` and the session files name the old commits; `git log --format='%h %s' prime-before-squash-2026-12-12` finds them by subject. The messages of the old history's first two commits hold the ChatGPT 5.6 Sol conversation that started the fork.

## Done by the first session

- 5: `inline-style` `flush()` takes the observer's undelivered records (`takeRecords()`) before handling a re-watched root's changes (3fc155906f07). Reviewers worried that this re-handles Dark Reader's own writes from the full update's rescan; measured in Karma with 100 inline-styled elements on sepia and dark-to-light changes: `flush()` collected 0–2 elements, so no filter was added.
- 6: `stylesheet-modifier` queues one async task per rule to rebuild, deduplicated by `rulesToRebuild`; each rule keeps the CSS rule it inserted, and `rebuildRule` finds its current index (fast path: saved index; fallback: `indexOf`; gone: skip), because after the page deletes an override rule, the saved indices delete the neighbours' overrides (0b15cd5b456f).
- 8: not fixed. Cancelling the throttled frame when the pause starts (old history: f4aa15237d9b, reverted by 3b16ff943b0b) left the changes collected before the pause unthemed for 2 s (e.g. 60 inline colors set in separate microtasks of one task), while the bug only costs one extra handling in that frame. A better fix would count pause attempts per frame instead of per mutation batch.
- 18: meta-theme-color test hooks moved inside their `describe` (975b22e44a8b).
- 15: the test of sheet owners that aren't connected uses 257 disconnected roots and attaches only the first (bac79f9a60d9). It only covers same-world setups (Karma, API build), not finding 2.
- 16: `waitFor()` in `shadow-dom.tests.ts` asserts its condition when it gives up, and the disabling test checks the root got its override first (07d7a8cfa10b).
- 19: `initialVarTypes` removed (7ae7c0dcb740).

Codex and Claude reviewed these as 8a3ef236dfc5..5fee75119a45 (ids from before messages were reworded); the reviews are in `~/.ai-code-reviews/*/3a5a579c1e150c90fe6377233072638ca95537eb..5fee75119a4572974c5f7e20ae34811fd5654630`.

## Done by the second session

The user chose the fixes of 1 and 2. The fixes have tests that were seen failing without them (not: 20, the order of the parts of a rule's key, the parents' keys of a pass that threw, the comparison of `ignoreImageAnalysis` lists); "extension" below means the tests in `tests/browser/e2e/shadow-dom.tests.ts`, run in Chrome (MV3) and Firefox with the extension installed (see `ai-notes/How to test Dynamic Mode changes.md`).

- 1: the rule key covers the whole chain of ancestors, and the parent of an override comes from the current rule (c5a12892e6e0). Upstream has the bug for `<style>` elements too: of `.one { & .child {…} } .two { & .child {…} }` only the first gets an override. Still the same key: rules that are only grouped differently, which matters when an anonymous `@layer` is split in two.
- 2 and 11: the proxy holds the owners of adopted sheets weakly and never forgets a live one, with strong references where `WeakRef` is missing (bac79f9a60d9); Dynamic Mode tells the proxy which nodes it rendered with `__darkreader__watchAdoptedStyleSheets` (5a743fcdbf72), as the proxy only knows what the page did while the proxy existed, and it is created anew with every theme; sheet changes are reported to owners that are not connected (fcb35230b301); the page setting the same sheets again, which drops the overrides, is reported (d5d378e36bb6). Extension tests for all but the third. Upstream fails three of them: a sheet changed while its only root was detached, a sheet changed after Dark Reader was turned off and on, the same sheets set again.
- 3: 5bfaa2d3623c.
- 4: `CSS.supports('all', content)` tells the values that only declarations take (7372dd118dc2). Checked against Firefox 162 with the meta pref on, including `revert-rule`, `env()` and an escaped parenthesis.
- 7: forgetting a root removes the `data-darkreader-inline-*` attributes (07d7a8cfa10b). The inline custom properties stay; so do the SVG inversion marker and its cache, as an SVG logo is analyzed once anyway.
- 9: 9b9f6a77f9a0. For adopted sheets the modifier only runs again after a sheet change or with a new theme object (`renderedSources` in `adopted-style-manger.ts`), which every update in the extension and the API brings.
- 10: a page flags its color scheme only when that is the only one it declares (the same commit as 4). Still missed with the pref off: a change of "Website appearance" to the scheme that all open pages declare.
- 12: forgetting a root destroys the managers of all its links (the same commit as 7); a connected link or style that becomes unmanageable, e.g. `rel` changed, was only handled when disabled (47280ba525b3).
- 13: 882ac441ae1c: in the same world as the proxy (API build, Karma), a full theme update read the rules of a sheet shared by N roots N+1 times.
- 20: d8a4d1285171.
- From the follow-up reviews: `btoa()` on an SVG logo with a character outside of Latin-1 threw and stopped the creation of the theme before the page was watched (ee3af8ba80a9); `setProperty()` on rules inserted after adoption or inside groups (1f9a41581485, which also drops the pass over all rules at every adoption); on Firefox, the rules of adopted sheets inside `@supports`, `@layer` and `@container` were never themed, as `instanceof` fails for rules from the page's world (0cfd307f9376, extension test).

Codex and Claude reviewed these as f4b849eeeabb..d861ba4f2c1f, 5e4813fe50f4..232f88c21cde and 49dc68ce151c..1c42fb674c9f (old ids, some from before messages were reworded); the reviews are in `~/.ai-code-reviews/*/RANGE`.

## Not done, and why

- 8: see above; nobody tried counting pause attempts per frame.
- 14 and 17: the initial async declaration that a type change leaves in the rule has the same property as its replacement, so CSSOM keeps only one, and until the replacement resolves the old value keeps the image visible; removing it would make the image flicker. Both values come from the same variable declaration, so they are the same.
- A reviewer's claim that the sync style's position watcher rebuilds with the theme of the first render (`style-manager.ts`, the `buildOverrides` closure): the closure is stale, but colors and gradients go through palette variables that follow the current theme, so no test showed a difference.

## For the user to decide

- SVG logos (`inline-style.ts` `analyzeSVGAsImage`): `svg.outerHTML` is HTML serialization, so an inline SVG without an explicit `xmlns`, or with `&nbsp;`, fails to load as an image and is never analyzed (and its other inline colors are skipped). `new XMLSerializer().serializeToString(svg)` fixes both (three reviewers reproduced it), but then many more logos get analyzed and possibly inverted.
- Firefox color scheme: `browser.browserSettings.overrideContentColorScheme` (needs the `browserSettings` permission) would give the background the "Website appearance" setting directly. Cheaper: a document that once matched the scheme it doesn't declare has shown that its meta has no effect, so its later reports could all be taken.

## Open, from the reviews (older problems, unverified unless noted)

- Proxy, changes that it doesn't see: an assignment to an index of `adoptedStyleSheets` (only `length` is watched; reproduced by a reviewer in both extensions); `insertRule()`/`deleteRule()` on a group or nested rule; `rule.style.color = …`, `style.cssText = …`, `selectorText`, `media.mediaText`, `sheet.disabled`; `setProperty()` on the rules of ordinary `<style>` sheets; a sheet adopted while its `replace()` is pending (Firefox); the watch event stopped by a page listener before it reaches `document`.
- Modifier: `@scope`, `@keyframes`, `CSSNestedDeclarations` (declarations after a nested rule) and `@page :first` (taken for a style rule by its `selectorText`, can throw on insert) aren't handled; a namespaced selector (`svg|circle`) throws on insert and stops the rest of the sheet; rules of the same text in two `@import`ed sheets share cached modifications (URLs resolved for the first); cached modifiers keep the rule object they were made for.
- Images: the filter selectors registered for cross-origin images (`mediaFilterSelectors`) stay after `ignoreImageAnalysis` changes; image selectors of nested rules (`& > .child`) and of adopted sheets are looked up in the document; `image.ts:72` has another `btoa()` that throws on non-Latin-1 text (inside a promise).
- Inline styles: an element removed, changed and added again in a connected tree keeps its old override (the same as 7, but upstream); shorthand overrides aren't removed (`unsetProps` only has the longhands); a failed SVG analysis is never retried.
- A style manager destroyed during a chain of `@import`s still fetches the rest; `cleanDynamicThemeCache()` pauses managers without destroying them, so a pending import can render afterwards; an older, longer import response can replace a newer copy (`corsCopiesTextLengths`).
- The `onTypeChange` listener in `stylesheet-modifier` calls `rebuildRule` synchronously inside `VariablesStore`'s notification loop, which has no try/catch.
- Nine upstream test files in `tests/inject/dynamic/` have top-level `beforeEach`/`afterEach`, which run around every spec of the run; other new tests assert `data-darkreader-inline-color` and `.darkreader--sync`, which the Plus build may not produce.

## How the fixes were checked

- Each new or changed test was first run in a `git clone --shared` copy (`/tmp/dr-base`, with `node_modules` symlinked) with only the test applied, to see it fail; for test-only changes, the code was mutated there instead (e.g. making `forgetShadowRoot` return early: `if ((root as any) !== 0) return;`, since `if (root)` narrows `root` to `never` and breaks the TS build).
- To run a single test file in Karma, temporarily change the `files` pattern in `tests/inject/karma.conf.js`; `console.log` in the code shows up in Karma's output.
- Karma takes about a minute in total (12–15 s of tests per browser). Jasmine's random order is on.
- A test expecting an error reported by the async queue (`setTimeout(() => { throw err; })`) can use `jasmine.spyOnGlobalErrorsAsync`.
- Once, with the fix-6 test on unfixed code, "should handle variables with background images" also failed in Chrome; it didn't fail in any other run. Watch for flakiness there.
