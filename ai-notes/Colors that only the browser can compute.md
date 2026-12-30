# Colors that only the browser can compute

Sites build palettes with e.g. `oklch(from var(--main) 0.1 c h)` or `oklch(var(--l) var(--c) var(--h))`. Found on https://www.matuzo.at/blog/2023/100daysof-day98 (2026-12-29), where all text and links stayed dark, as replacing the variable in such a color doesn't change its lightness.

- `lab()`, `lch()`, `oklab()`, `oklch()`, `hwb()`, `color()` and `contrast-color()` with variables: `modifyComputedColor()` in `variables.ts` wraps the original color in `hsl(from … h S L)`, so the variables can have other values in each element. It approximates `modify-colors.ts` with the lightness that black, gray and white get there, and with the tint of neutral colors. Sepia for other colors and the shifts of blue and yellow hues are missing. With the default theme, a channel is off by 4 (backgrounds) to 11 levels (texts) on average, and by 0 for white. Animated elements compute such colors in each frame, so keep the formulas short: 18 rainbow buttons on mui.com take 70 ms more during the benchmark.
- `rgb()` and `hsl()` with variables: in longer values (`1px solid hsl(var(--border))`, gradients, shadows), they get the wrapper too. If the color is the whole value, `insertVarValues()` puts one value per variable into it, which gives exact colors, but elements that define other values get the wrong one. The wrapper could replace that too. `rgb(var(--channels))` with an optional opacity only gets the modified channels, which is exact.
- `color-mix()` with variables: only the variables are replaced, so a literal `white` in it stays white, except in `box-shadow`, where all literal colors in `color-mix()` and `light-dark()` are modified.
- The wrapped colors aren't in the palette, and neither are channels such as `--x: 255, 255, 255`. Once a page had one (`hasUnregisteredColors`), a change of the theme's colors renders everything again.
- The browser needs relative colors where the channels of `hsl()` are numbers (`isRelativeHSLColorSupported`), else only the variables are replaced.

A canvas parses the colors that `parse()` in `color.ts` can't read itself, also `rgb()` and `hsl()` with functions in them, e.g. `rgb(calc(1 + 2), max(3, 4), 5)`, after `insertVarValues()` replaced the variables:

- Upstream calculates `calc()` itself (`lowerCalcExpression()`, `math-eval.ts`), but rounds each result to an integer, so an opacity like `calc(0.5 * 0.5)` became 0 or 1, and it can't read parentheses. The canvas takes about 1 µs longer for a color that isn't cached; creating it takes 0.5 ms (Chrome) or 1.2 ms (Firefox) once per document that needs it.
- `fillStyle` has the channels and the opacity in 8 bits. The painted pixel is less exact for semi-transparent colors (up to 13 levels off at an opacity of 4%), and in pages it can be random with Firefox's `privacy.resistFingerprinting`; content scripts are exempt. Chrome doesn't write `oklch()`, `color-mix()`, relative colors etc. as `rgba()`, so their pixels are still read.
- The canvas adds missing brackets, so `domParseColor()` rejects colors without them.
- Units like `em` in a color are resolved for the canvas and not for the element.

Not handled:

- More forms of colors that aren't parsed or parsed wrong, most of them in upstream too (channels that are `none`, `light-dark()` with hex colors or nested functions, nested `color-mix()`, negative hues), are in the reviews in `~/.ai-code-reviews/*/3d7346f4004f*..9db8af59a19c*`.
- `border-image` in shorthand form. Matuzo paints the bar of its menu with it on narrow screens, so it has a fix in `dynamic-theme-fixes.config`.
- Variables in the inline style of `<html>` that refer to other variables, if they are only used in `background`, gradients or shadows: `getRootVarsText()` doesn't replace the names, so with `<html style="--bg: var(--white)">`, `background: var(--bg)` stays white. For `background-color` and `color`, the inline style gets the right copies too, and they win. Of 757 home pages, only chem.libretexts.org had such colors (Hypothesis), and they were right.
- Literal colors in a gradient that also has a variable, if it isn't in a variable itself.
- `text-shadow` and `text-decoration-color` with variables.
- `currentcolor` in e.g. `color-mix()`: the canvas that parses such colors takes it for black (not in shadows, which keep it).
- Layers and media queries of an `@import` when the rules are read from the CSSOM, i.e. for a `<link>` with a relative URL (`getRulesSync()` in `style-manager.ts`). Only the copy of the text has them. The layer of an `@import … layer;` without a name comes after all others in the override.
