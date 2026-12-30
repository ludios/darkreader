# Lines that disappear

What made lines and boxes vanish on x.com (dark theme), found on 2026-12-27 by comparing the computed borders and screenshots of the recorded sites (`~/.cache/dr-bench`, loaded with `bench/corpus.mjs`, API build without site fixes) with and without Dark Reader. For the dark themes, set `data-theme="dark"` on the root and emulate `prefers-color-scheme: dark`.

- **Semi-transparent light colors** (`rgba(255, 255, 255, 0.15)`) were darkened like opaque ones, and the opacity then hid the rest.
	- Borders: `modifyBorderHSL()` divides the darkened lightness by the alpha, at most up to the original lightness. An opaque white border isn't lighter than one at 20%, so a border that gets more opaque on focus or hover can look the same or a bit darker. Avoiding that would make the lines of x.com up to 40% darker.
	- Backgrounds: `modifySolidBackgroundColor()` lets light colors below 50% opacity add as much light as the theme's background color has. It brings back panels on imdb and buttons on twitch. With a black background color in the theme, that is none, so such boxes still vanish.
	- Backgrounds have a palette type of their own (`overlay`), because gradients and shadows must not get these colors: "read more" fades got a light band, and transparent white got NaN with a black theme. The `${...}` colors of site fixes don't get them either, as some fixes put 5% of white on each nested element or multiply an image by white at 50%. From 50% on, white is mostly a veil on light pages (MUI's header), and `image-ink.ts` and `image-cutout.ts` compare such surfaces with opaque colors. A variable that is used for both a background and a gradient or a shadow still has the lighter color in both.
- **Variables in border styles and widths** were replaced by their border color copies. In Tailwind 4, `border-b`, `border-t` and `border-l` usually get `--tw-border-style` only from the `initial-value` of `@property`, which Dark Reader didn't read, so there was no copy and no border: over 500 elements on tailwindcss.com, with upstream 4.9.138 too. Upstream's global site fix for `.border-b` hid a part of this, and removed the borders of pages without that variable.
- **Defaults of `@property`**, e.g. the positions of gradients and the parts of `box-shadow` in Tailwind 4: a single copy that isn't defined makes the whole gradient or shadow invalid. Fades behind text disappeared, so the text on them couldn't be read (x.com/github without a login, photo labels on tailwindcss.com). Now `getRegisteredVarsText()` writes the same `@property` rules for the copies. They need the original `syntax`, as the `<length>` `0` has to become `0px` for `calc()`, and the original `inherits`, as copies got to child elements before. Of 757 home pages from the site fixes, 53 use Tailwind 4.
- **Empty fallbacks**: `var(--tw-ring-inset,)` lost its comma, which made each `ring` of Tailwind 4 invalid.
- **The ring around avatars on x.com** is a border in the color of the page, and black borders are made light. This has a site fix. Using the background color for each border whose variable is named like a background was tried and dropped: it dimmed lines on wikipedia, the outline of a label on github and a border on gitlab.

Not fixed:

- `border: 1px var(--style) red`: the line stays, but its color isn't modified.
- An `@property` rule in a shadow root, which the browser ignores, is used for the copies in the whole document. Variables of `CSS.registerProperty()` aren't known. An initial value that is an image has no copy.
- The opacity isn't known when it is outside of the variable: `rgba(var(--rgb), 0.15)`, `color-mix(in oklab, var(--white) 15%, transparent)`.
- The override of `border: 1px solid var(--c)` wins over a later `border-top-width: 0` in the same sheet that has no variable (airbnb, mui, guardian, mdn, imdb and reddit have borders that differ, which wasn't traced for each).
- nytimes loses the borders of about 30 elements; the cause wasn't looked for.
