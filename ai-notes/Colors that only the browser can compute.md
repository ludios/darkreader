# Colors that only the browser can compute

Sites build palettes with e.g. `oklch(from var(--main) 0.1 c h)` or `oklch(var(--l) var(--c) var(--h))`. Found on https://www.matuzo.at/blog/2023/100daysof-day98 (2026-12-29), where all text and links stayed dark, as replacing the variable in such a color doesn't change its lightness.

- `lab()`, `lch()`, `oklab()`, `oklch()`, `hwb()`, `color()` and `contrast-color()` with variables: `modifyComputedColor()` in `variables.ts` wraps the original color in `hsl(from … h S L)`, so the variables can have other values in each element. It approximates `modify-colors.ts` with the lightness that black, gray and white get there. The tint of neutral colors, sepia, and the shifts of blue and yellow hues are missing.
- `rgb()` and `hsl()` with variables, except for simple forms such as `rgb(var(--channels))`: `insertVarValues()` puts one value per variable into the color, so elements that define other values get the wrong color. The wrapper could replace that too.
- `color-mix()`: only the variables are replaced, so a literal `white` in it stays white.
- The wrapped colors aren't in the palette. Once a page had one (`hasComputedColors`), a change of the theme's colors renders everything again.
- The browser needs relative colors where the channels of `hsl()` are numbers (`isRelativeHSLColorSupported`), else only the variables are replaced.

Not handled:

- `border-image` in shorthand form. Matuzo paints the bar of its menu with it on narrow screens, so it has a fix in `dynamic-theme-fixes.config`.
- Variables in the inline style of `<html>` that refer to other variables: `getRootVarsText()` doesn't replace the names, so `<html style="--bg: var(--white)">` stays white.
- Literal colors in a gradient that also has a variable, if it isn't in a variable itself.
- `text-shadow` and `text-decoration-color` with variables.
- `currentcolor` in e.g. `color-mix()`: the canvas that parses such colors takes it for black.
- Layers and media queries of an `@import` when the rules are read from the CSSOM, i.e. for a `<link>` with a relative URL (`getRulesSync()` in `style-manager.ts`). Only the copy of the text has them. The layer of an `@import … layer;` without a name comes after all others in the override.
- Variables that are only defined by `@property` and aren't colors, e.g. `--tw-gradient-from-position` of Tailwind 4: `var(--from) var(--position)` in a variable becomes `var(--darkreader-bg--from) var(--darkreader-bg--position)`, and as the last one doesn't exist, the gradient disappears. Minified, i.e. without the space, it works, because `getVariablesMatches()` skips a variable right after another one.
