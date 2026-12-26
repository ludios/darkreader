# The background of the root element

Dark Reader forces the background of `html` (`getModifiedUserAgentStyle()` in `modify-css.ts`), so that a page never keeps a light root when its style can't be modified (upstream issue 409). Before 2026-12-26 the forced color always was the one that white turns into. On x.com in its dark theme, `html` and `body` are black and `body` has `height: 100%`, so the page became gray below the first viewport.

Now each override of a rule for `html` or `:root` also sets `--darkreader-root-background`, and the forced rule uses it. No script has to notice when the page changes its theme, as the cascade does it. Of the recorded sites (`~/.cache/dr-bench`), this only changes x.com and imdb (black as without Dark Reader).

- Only solid colors that are written in the rule itself are used. The first version (6a9f1553213a) also used variables, which made mdn, discourse and reddit's dark theme more uniform, but Docusaurus sites have `html { background-color: var(--ifm-background-color) }` with `transparent` in the variable, so their root became transparent.
- `body` only gets the color in dark mode, as the default text color of the light mode is dark.

Not handled:

- Pages without a background on `html`, but with one on `body` that is shorter than the page, e.g. Wikipedia: 27,30,31 in the first viewport and 24,26,27 below. Without Dark Reader the browser paints the whole canvas in the color of `body`, but only while `html` is transparent. CSS can't pass a color from `body` to `html`, so it would take a script that notices when the color of `body` changes.
- Colors in variables. The color would have to be painted over the default one, e.g. with `rgb(from …)`.
- Rules that only match the root by a class or an attribute (`.dark`, `[data-theme]`) or are nested, inline styles, and values that Dark Reader doesn't modify (`revert`). The root then has the default color, or that of an `html` rule that such a rule overrides.
- Site fixes can't change the background of `html`: since 7bdf63ed3714 (April 2024) the forced rule is in a layer, and there `!important` wins over the one in a fix. So e.g. the fixes for deadpixeltest.org, foolcontrol.org, stardewvalleywiki.com and vcb-s.com, which make it transparent, do nothing. A fix can set `--darkreader-root-background` instead.
