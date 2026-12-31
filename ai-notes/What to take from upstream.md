# What to take from upstream

On 2026-12-31, `main` of darkreader/darkreader was read up to 925b2632d602 (the fork sits on 4.9.138, ea142c7a5029).

- Taken as they are, with `git cherry-pick -x`: all 30 commits to `src/config`, c709856d3631 (single-label hosts) and bb0873362552 (browser tests). `git cherry 925b2632d602 prime` recognizes them, so a rebase drops them.
- Written anew, so a rebase may stop at them; compare with upstream's version then:
	- 3cd82cdb0722: a53b53966df0. Upstream's `cssURLRegex` throws "Maximum call stack size exceeded" on a data URL of 20 MB, and takes 100 ms instead of 10 ms on one of 8 MB (in Node). 4d0553acda1d and e6f752419c6b belong to it, too.
	- c943346e9a1e: 429fe5b581eb. a0f0b0e9559e is a follow-up.
	- c4cc464d33fc: the open pull request #16386.
	- 032ec6bdabe9: the parts of 9ef63c786a05 and 34504c107b44 about private windows. The latter also splits the cache by the origin of the tab.
- Nothing to do for 5ed4fc09145b: the fork's `tryConvertDataURLToBlobSync()` reads all data URLs that the download can give.

## The new INVERT rules

Checked with `invert-visit.mjs` and `invert-compare.mjs` (see [Making black lines in images light](<Making black lines in images light.md>)): only the logo of ostdeutscheallgemeine.com had to go (8dbc4995acb5). For csair.com and the vor9.de sites, the analysis gives the same result. On triquetrahealth.com the rule changes the colors of some images, but small dark icons are easier to see with it. No inverted images were found on the pages opened for airchina.us, flightconnections.com, flightsfrom.com, flyscoot.com, goindigo.in, renfe.com and singaporeair.com, and airindia.com didn't load, so their rules weren't checked.

## Waiting for a release

- The checks before loading from other servers, b50b7a29fbea … 074242fcde20 with 02f0cc9ac7db and a54c9d8f16f9: images and CSS are only loaded if the page itself could load them. The fork only checks the host name, so a public name with a private address gets through. Take these with a rebase, not one by one, as they keep rewriting each other. Look at: the page loads every image from another server once more before the analysis (`canLoadImage()`), also for `image-ink.ts`, whose images the page has already loaded; CSS that is redirected to a server without CORS headers is no longer themed (`fetchContent()`).
- 925b2632d602 (strings with `/*`, `url(` or `;` in CSS).
- Open pull request #16458: when Chrome prerenders a page that has a dark theme, Dark Reader is turned off in the visible page of the same tab. The fork has the same code; not reproduced.

## Rebasing

A trial onto fd5fab432c6b stopped at 6 of the first 315 commits, in the nine files that both sides changed, and then at 9f059b20421f, as the line endings of `docs/computer-parts-before.webp` make it look modified. The rest wasn't tried. 55 ids in these notes are of commits that would get new ones.

## Known problems with the text of style sheets

Only for sheets that Dark Reader copies as text (from another server, or with imports); upstream has them, too. `getCSSURLValue()` removes backslashes instead of decoding escapes such as `\31 0.svg`. `url(…)`, `@import` and comments are also found inside of strings; 925b2632d602 fixes that.
