# What to take from upstream

On 2026-12-31, `origin/main` was read up to 925b2632d602 (the fork sits on 4.9.138, ea142c7a5029).

- Taken as they are, with `git cherry-pick -x`: all 30 commits to `src/config`, c709856d3631 (single-label hosts) and bb0873362552 (browser tests). `git cherry` recognizes them, so a rebase drops them.
- Written anew, so a rebase may stop at them; compare with upstream's version then:
	- 3cd82cdb0722: a53b53966df0. Upstream's `cssURLRegex` throws "Maximum call stack size exceeded" on a data URL of 20 MB, and takes 10 times as long on one of 1 MB.
	- c943346e9a1e: 429fe5b581eb.
	- c4cc464d33fc: the open pull request #16386.
	- 032ec6bdabe9: the part of 9ef63c786a05 about private windows. 34504c107b44 also splits the cache by the site of the tab.
- Nothing to do for 5ed4fc09145b: the fork's `tryConvertDataURLToBlobSync()` reads all data URLs that the download can give.

## Waiting for a release

- The checks before loading from other servers, b50b7a29fbea … 074242fcde20 with 02f0cc9ac7db and a54c9d8f16f9: images and CSS are only loaded if the page itself could load them. The fork only checks the host name, so a public name with a private address gets through. Take these with a rebase, not one by one, as they keep rewriting each other. Look at: the page loads every image from another server once more before the analysis (`canLoadImage()`), also for `image-ink.ts`, whose images the page has already loaded; CSS that is redirected to a server without CORS headers is no longer themed (`fetchContent()`).
- 925b2632d602 (strings with `/*`, `url(` or `;` in CSS).
- Open pull request #16458: when Chrome prerenders a page that has a dark theme, Dark Reader is turned off in the visible page of the same tab. The fork has the same code; not reproduced.

## Rebasing

A trial onto fd5fab432c6b stopped at 6 of the first 315 commits, in the nine files that both sides changed, and then at 9f059b20421f, as the line endings of `docs/computer-parts-before.webp` make it look modified. The rest wasn't tried. 55 ids in these notes are of commits that would get new ones.
