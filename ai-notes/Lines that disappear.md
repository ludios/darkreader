# Lines that disappear

What made lines and boxes vanish on x.com (dark theme), found on 2026-12-27 by comparing the computed borders and screenshots of the recorded sites (`~/.cache/dr-bench`, loaded with `bench/corpus.mjs`, API build without site fixes) with and without Dark Reader. For the dark themes, set `data-theme="dark"` on the root and emulate `prefers-color-scheme: dark`.

- **Semi-transparent white and light gray** (`rgba(255, 255, 255, 0.15)`) was darkened like opaque white, and the opacity then hid the rest. `limitDarkening()` in `modify-colors.ts` divides the darkened lightness by the alpha, at most up to the original lightness. It is used for borders and for neutral backgrounds, and so for gradients and shadows too, as they share the palette.
	- Backgrounds: brings back panels on imdb and buttons on twitch. On light pages, white veils (MUI's header) get up to 25 of 255 levels lighter than the page. With a black background color in the theme, nothing changes, so such boxes still vanish.
	- An opaque white border isn't lighter than one at 20%, so a border that gets more opaque on focus or hover can look the same or a bit darker. Avoiding that would make the lines of x.com about 40% darker.
- **Variables in border styles and widths** were replaced by their border color copies. In Tailwind 4, `border-b`, `border-t` and `border-l` usually get `--tw-border-style` only from the `initial-value` of `@property`, which Dark Reader doesn't read, so there was no copy and no border: over 500 elements on tailwindcss.com, with upstream 4.9.138 too. Upstream's global site fix for `.border-b` hid a part of this, and removed the borders of pages without that variable.
- **The ring around avatars on x.com** is a border in the color of the page, and black borders are made light. This has a site fix. Using the background color for each border whose variable is named like a background was tried and dropped: it dimmed lines on wikipedia, the outline of a label on github and a border on gitlab.

Not fixed:

- `border: 1px var(--style) red` and `box-shadow` with variables that only have an `initial-value` still break. Some shadows are missing on tailwindcss.com (14 elements) and x.com (2).
- The opacity isn't known when it is outside of the variable: `rgba(var(--rgb), 0.15)`, `color-mix(in oklab, var(--white) 15%, transparent)`.
- The override of `border: 1px solid var(--c)` wins over a later `border-top-width: 0` in the same sheet that has no variable (airbnb, mui, guardian, mdn, imdb and reddit have borders that differ, which wasn't traced for each).
- nytimes loses the borders of about 30 elements; the cause wasn't looked for.
