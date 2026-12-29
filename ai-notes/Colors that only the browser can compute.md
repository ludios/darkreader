# Colors that only the browser can compute

Sites build palettes with e.g. `oklch(from var(--main) 0.1 c h)` or `oklch(var(--l) var(--c) var(--h))`. Found on https://www.matuzo.at/blog/2023/100daysof-day98 (2026-12-29), where all text and links stayed dark, as replacing the variable in such a color doesn't change its lightness.

- `rgb()` and `hsl()` with variables: `insertVarValues()` puts one value per variable into the color, so elements that define other values get the wrong color.
- `lab()`, `lch()`, `oklab()`, `oklch()`, `hwb()`, `color()` and `contrast-color()` with variables: `modifyComputedColor()` in `variables.ts` wraps the original color in `hsl(from … h S L)`. The lightness is a line between what Dark Reader makes of black, gray and white, so each element keeps its own hue. It approximates `modify-colors.ts`: the tint of neutral colors and the shifts of blue and yellow hues are missing.
- Relative colors that keep the lightness (`oklch(from var(--main) l c h / 0.5)`) and `color-mix()`: only the variable is replaced, as this is exact.
- The wrapped colors aren't in the palette, so with `hasComputedColors` a change of the theme's colors renders everything again.
- Browsers need relative colors where the channels of `hsl()` are numbers (`isRelativeHSLColorSupported`), others keep the old behavior.

Not handled:

- `border-image` with gradients. The site paints the bar of its menu with it on narrow screens, so it has a fix in `dynamic-theme-fixes.config`.
- Variables in the inline style of `<html>` that refer to other variables: `getRootVarsText()` doesn't replace the names, so `<html style="--bg: var(--white)">` stays white.
