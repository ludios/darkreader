# Colors that only the browser can compute

Sites build palettes with e.g. `oklch(from var(--main) 0.1 c h)` or `oklch(var(--l) var(--c) var(--h))`. Found on https://www.matuzo.at/blog/2023/100daysof-day98 (2026-12-29), where all text and links stayed dark, as replacing the variable in such a color doesn't change its lightness.

- `lab()`, `lch()`, `oklab()`, `oklch()`, `hwb()`, `color()` and `contrast-color()` with variables: `modifyComputedColor()` in `variables.ts` wraps the original color in `hsl(from … h S L)`, so the variables can have other values in each element. It approximates `modify-colors.ts` with the lightness that black, gray and white get there. The tint of neutral colors, sepia, and the shifts of blue and yellow hues are missing.
- `rgb()` and `hsl()` with variables, except for simple forms such as `rgb(var(--channels))`: `insertVarValues()` puts one value per variable into the color, so elements that define other values get the wrong color. The wrapper could replace that too.
- `color-mix()`: only the variables are replaced, so a literal `white` in it stays white.
- The wrapped colors aren't in the palette. Once a page had one (`hasComputedColors`), a change of the theme's colors renders everything again.
- The browser needs relative colors where the channels of `hsl()` are numbers (`isRelativeHSLColorSupported`), else only the variables are replaced.

Colors without variables, e.g. `rgb(calc(1 + 2), max(3, 4), 5)` once the values of its variables are in it, are parsed by a canvas (`domParseColor()` in `color.ts`). Upstream calculates `calc()` itself (`lowerCalcExpression()`, `math-eval.ts`), but rounds each result to an integer, so opacities became 0 or 1, and can't read parentheses. The canvas costs about 1 µs more per new color, and 0.5 ms (Chrome) or 1.2 ms (Firefox) once per page. `fillStyle` gives `rgb()`, `hsl()` and `hwb()` colors back exactly; the painted pixel is up to 6 levels off at an opacity of 4%, and random in pages with Firefox's `privacy.resistFingerprinting` (not tried in the extension's own world). The canvas also takes colors whose last bracket is missing, so the code that cuts a color out of a value has to find all of it.

Not handled:

- A color that comes after a variable in the same shadow, e.g. `0 0 var(--blur) red`: `getShadowModifierWithInfo()` takes the variable for the color.
- `border-image` in shorthand form. Matuzo paints the bar of its menu with it on narrow screens, so it has a fix in `dynamic-theme-fixes.config`.
- Variables in the inline style of `<html>` that refer to other variables: `getRootVarsText()` doesn't replace the names, so `<html style="--bg: var(--white)">` stays white.
- Literal colors in a gradient that also has a variable, if it isn't in a variable itself.
- `text-shadow` and `text-decoration-color` with variables.
- `currentcolor` in e.g. `color-mix()`: the canvas that parses such colors takes it for black.
- Layers and media queries of an `@import` when the rules are read from the CSSOM, i.e. for a `<link>` with a relative URL (`getRulesSync()` in `style-manager.ts`). Only the copy of the text has them. The layer of an `@import … layer;` without a name comes after all others in the override.
- Variables that are only defined by `@property` and aren't colors, e.g. `--tw-gradient-from-position` of Tailwind 4: `var(--from) var(--position)` in a variable becomes `var(--darkreader-bg--from) var(--darkreader-bg--position)`, and as the last one doesn't exist, the gradient disappears. Minified, i.e. without the space, it works, because `getVariablesMatches()` skips a variable right after another one.
