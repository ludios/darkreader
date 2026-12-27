# Lines that disappear

What made borders vanish on x.com (dark theme), found on 2026-12-27 by comparing the computed borders of the recorded sites (`~/.cache/dr-bench`, loaded with `bench/corpus.mjs`) with and without Dark Reader. For the dark themes, set `data-theme="dark"` on the root and emulate `prefers-color-scheme: dark`.

- **Semi-transparent light borders** (`rgba(255, 255, 255, 0.15)`) were darkened like opaque ones, and the alpha was applied on top of that. `modifyBorderHSL()` now raises the lightness by the transparency, at most to the original one.
- **Variables in border styles and widths** were replaced by their border color copies. Tailwind 4 sets `--tw-border-style` only with the `initial-value` of `@property`, so the copy didn't exist, and `border-b`, `border-t` and `border-l` had no style. Upstream 4.9.138 does this too: over 500 elements on tailwindcss.com.

Not fixed:

- `modifyBgHSL()` treats semi-transparent white in the same way, so lines and boxes that are made with `background-color` still vanish on dark pages: on x.com, the search box (white at 8%) and the lines beside "or" in the login box. The formula for borders would work there too, but it would also change overlays, gradients and shadows on light pages, so look at many sites first.
- The override of `border: 1px solid var(--c)` wins over a later `border-top-width: 0` that has no variable, so a border appears or disappears (airbnb, mui, guardian, mdn, imdb, reddit).
- nytimes loses the borders of about 30 elements; the cause wasn't looked for.
- Opaque black borders become light, so avatars on x.com, which have a border in the color of the page, get a visible ring.
