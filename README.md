A personal fork of [Dark Reader](https://github.com/darkreader/darkreader) with performance improvements and fixes to make diagrams stay readable.

<table>
    <tr><th width="50%">Dark Reader 4.9.138</th><th width="50%">This fork</th></tr>
    <tr>
        <td align="center"><img width="223" src="docs/red-black-tree-before.png" alt="Trees whose black lines and triangles are barely visible on the dark page"></td>
        <td align="center"><img width="223" src="docs/red-black-tree-after.png" alt="The same trees with light lines and triangles, and light rings around the labeled black nodes"></td>
    </tr>
    <tr>
        <td><img src="docs/flow-chart-before.png" alt="A flow chart whose black arrows are barely visible on the dark page"></td>
        <td><img src="docs/flow-chart-after.png" alt="The same flow chart with light arrows. The text in its light blue boxes is still black"></td>
    </tr>
    <tr>
        <td><img src="docs/logos-before.png" alt="Logos whose black text is barely visible on the dark page"></td>
        <td><img src="docs/logos-after.png" alt="The same logos with light text. A dark blue letter is light blue"></td>
    </tr>
    <tr>
        <td><img src="docs/computer-parts-before.webp" alt="Photos of cables, routers and circuit boards. Each is a white box on the dark page"></td>
        <td><img src="docs/computer-parts-after.webp" alt="The same photos without the white boxes"></td>
    </tr>
    <tr>
        <td><img src="docs/gamecube-before.webp" alt="A purple game console and its controller in a large white box on the dark page"></td>
        <td><img src="docs/gamecube-after.webp" alt="The same photo without the white, also inside the loop of the cable and under the handle. The white parts of the console are still white"></td>
    </tr>
    <tr>
        <td><img src="docs/super-nintendo-before.webp" alt="A light gray game console, its controller, and a power supply with a black caption, each in a white box"></td>
        <td><img src="docs/super-nintendo-after.webp" alt="The same photos without the white boxes. The caption is light"></td>
    </tr>
</table>

From [Red–black tree](https://en.wikipedia.org/wiki/Red%E2%80%93black_tree) (trees by Nomen4Omen, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)), [Parsing Protobuf at 2+GB/s](https://blog.reverberate.org/2021/04/21/musttail-efficient-interpreters.html) by Josh Haberman, and [SVG logos of companies](https://commons.wikimedia.org/wiki/Category:SVG_logos_of_companies) (the page of each file has its license). The photos of [computer parts](https://commons.wikimedia.org/wiki/User:Evan-Amos/Everyday), the [GameCube](https://commons.wikimedia.org/wiki/User:Evan-Amos/VOGM/GameCube) and the [Super NES](https://commons.wikimedia.org/wiki/User:Evan-Amos/VOGM/SNES101) are by Evan-Amos, and in the public domain except the [motherboard](https://commons.wikimedia.org/wiki/File:A790GXH-128M-Motherboard.jpg) ([CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), as are the two screenshots with it).

Images:

- In Dynamic mode (the default), black lines and text in transparent images become light, and dark colors such as navy become lighter. Black text in a light box usually stays black.
- The white around a product photo becomes transparent, so search results in shops aren't a grid of white boxes anymore. Other colors become transparent too, if the page has the same color behind the image. The gaps between the legs of a chair and soft shadows become dark too, white parts of the product usually stay white, and black text beside it becomes light.
- White products on white keep a rough white outline. "Precise edges of pale products" finds their edges with an AI model on your computer, in Chrome (140 or newer) and Firefox (153 or newer). It's off by default, as it downloads 430 MB and needs a fast graphics card. In Firefox on Linux, first set `dom.webgpu.enabled` to `true` in `about:config`.
- Images up to ten screens away are changed before you scroll to them. Up to 8 background threads do the work, and fewer on small or busy computers.
- This needs no site fixes. It covers `<img>` elements, but not CSS backgrounds. Diagrams, QR codes, black logos and black shapes on their own white background usually keep it.
- Both can be turned off, for all websites or only for one, and so can Dark Reader's older changes of icons and CSS backgrounds: see "Images" under "See all options" in the popup. (This is the popup's new design, which is on by default now. If you still have the old one, use "Enable design prototype" on the "Advanced" tab of the developer tools.) Rules like `INVERT` in site fixes still apply.
- The results for the latest 500,000 images or so are stored (100-250 MB), so images that you have seen before change almost at once. The database has no addresses, only hashes of them, and private windows don't use it.
- No more light boxes behind diagrams with black lines on Wikipedia.
- Removed more than 80 `INVERT` rules. Some hid logos or turned photos into negatives, and the others changed colors and are no longer needed.

Speed:

- While 27 popular pages load in Chrome, Dark Reader adds 4.0 s of CPU time in total, instead of 15.9 s. Reddit alone went from 7.6 s to 0.2 s. (Measured with saved copies of the pages, without their scripts and images, so the new analysis of images isn't included.)
- Pages that animate inline colors, or insert CSS rules one by one, need less CPU time too.
- Dark Reader no longer keeps web components in memory after a page removes them.

Bug fixes:

- Firefox Nightly: with "Use system color scheme" on, opening a light-only page such as nytimes.com no longer turns Dark Reader off in every tab ([#16231](https://github.com/darkreader/darkreader/issues/16231)).
- Web components stay dark when they set their adopted style sheets again. In Firefox, `@supports`, `@layer` and `@container` blocks in these sheets are no longer skipped.
- An SVG logo with, for example, a Chinese title no longer stops Dark Reader from changing the rest of the page.
- Turning Dark Reader off while a page is loading no longer leaves parts of it dark.
- Switching between dark and light mode also updates SVG logos.
- The brightness, contrast, sepia and grayscale sliders also change images that site fixes invert, and the theme color of the page, as soon as you release them.
- Fewer wrong colors after a page deletes or reorders its CSS rules, or loads its CSS variables late.
- Thin lines and faint boxes on pages that are dark already, such as x.com, don't disappear anymore, and neither do the borders of websites made with Tailwind 4.

This fork isn't in any extension store. To install it, run `npm install` and `npm run build` with Node.js 22 or later, then:

- Chrome: turn on developer mode in `chrome://extensions`, click "Load unpacked", and choose `build/release/chrome-mv3`.
- Firefox: click "Load Temporary Add-on" in `about:debugging`, and choose `build/release/firefox/manifest.json`. It's gone after a restart. To keep it, install `build/release/darkreader-firefox.xpi` in Nightly or Developer Edition with `xpinstall.signatures.required` set to `false` in `about:config`, and turn off automatic updates for it, or Firefox can replace it with the original.

Leave the advanced setting "Synchronize sites fixes" off (the default), as it replaces this fork's site fixes with upstream's.

The rest of this README, with its store links, is from the original Dark Reader.

---

<p align="center"><a href="https://darkreader.org" target="_blank" rel="noreferrer noopener"><img width="250" alt="Dark Reader's mascot" src="https://raw.githubusercontent.com/darkreader/darkreader.github.io/master/images/darkreader-mascot.svg"></a></p>
<p align="center">Dark Reader <strong>analyzes</strong> web pages and aims to <strong>reduce eyestrain</strong> while browsing the web.</p>
<br/>
<p align="center"><a rel="noreferrer noopener" href="https://chromewebstore.google.com/detail/dark-reader/eimadpbcbfnmbkopoojfekhnkhdbieeh"><img alt="Chrome Web Store" src="https://img.shields.io/badge/Chrome-141e24.svg?&style=for-the-badge&logo=google-chrome&logoColor=white"></a>  <a rel="noreferrer noopener" href="https://addons.mozilla.org/firefox/addon/darkreader/"><img alt="Firefox Add-ons" src="https://img.shields.io/badge/Firefox-141e24.svg?&style=for-the-badge&logo=firefox-browser&logoColor=white"></a>  <a rel="noreferrer noopener" href="https://darkreader.org/safari/"><img alt="Apple App Store" src="https://img.shields.io/badge/Safari-141e24.svg?&style=for-the-badge&logo=safari&logoColor=white"></a>  <a rel="noreferrer noopener" href="https://microsoftedge.microsoft.com/addons/detail/dark-reader/ifoakfbpdcdoeenechcleahebpibofpc/"><img alt="Edge Addons" src="https://img.shields.io/badge/Edge-141e24.svg?&style=for-the-badge&logo=microsoft-edge&logoColor=white"></a>  <a el="noreferrer noopener" href="https://addons.thunderbird.net/thunderbird/addon/darkreader"><img alt="Thunderbird" src="https://img.shields.io/badge/Thunderbird-141e24.svg?&style=for-the-badge&logo=thunderbird&logoColor=white"></a>

<h2 align="center">Dark Reader</h2>
<br/>
<p align="center">Dark Reader is an <strong>open-source</strong> MIT-licensed <strong>browser extension</strong> designed to analyze web pages. Dark Reader will generate a dark mode that aims to <strong>reduce the eyestrain</strong> of the user. Dark Reader is <strong>feature-rich</strong> and is customizable in many ways throughout the UI.</p>
<br/>
<br/>

## Questions

Most questions can be answered by reading the [help page](https://darkreader.org/help/).
If the help page doesn't answer your question, open up a new [discussion](https://github.com/darkreader/darkreader/discussions).

## How to contribute

Read more about contributing to Dark Reader in [CONTRIBUTING.md](https://github.com/darkreader/darkreader/blob/main/CONTRIBUTING.md).

## Building for use

Dark Reader build script requires a JavaScript runtime, either Node.js or Deno. We recommend using Node.js, Deno support is experimental.

### Building with Node.js

You can install the extension from a file.
Install [Node.js](https://nodejs.org/) (we recommend LTS or higher, but any version at or above 15 will work). Download the source code (or check out from git).
Open the terminal in the root folder and run:

- `npm install`
- `npm run build` or `npm run build [-- flags]`

This will create a `build/release/darkreader-chrome.zip` file for use in a Chromium-based browser and a `build/release/darkreader-firefox.xpi` file for use in Firefox.

You can customize the build process by passing flags to build script. To see all flags, run `npm run build -- --help`.

### Building with Deno

You can build Dark Reader with an alternative runtime called [Deno](https://deno.land/). For this run `deno:bootstrap` script (e.g., via `npm run deno:bootstrap` or manually copy the command from `package.json`). Then run the same commands described above.

Please note that if you encounter the error `Too many open files (os error 24)`, then you should use the newer version of Deno (preferably built from source or canary).

### Bundling with official Firefox store signatures (experimental)

Before publication, extension stores provide digital signatures for extensions. These digital signatures certify the integrity of the archive (that the extension bundle did not get corrupted or bit-rotted) and that the extension store performed very basic extension validation.

Dark Reader repository contains these digital signatures and you can add them to the extension bundle. The following will build Dark Reader for Firefox version 4.9.63:
```
npm run build -- --firefox --version=4.9.63
```

Please note that only Firefox Add-ons store signatures are present in the repository right now. Also, due to NodeJS and TypeScript version compatibility, one might have to first check out the old revision (commit), then build the extension files, then check out the recent commit and create the bundle (by running only `signature` and `zip` steps).

## Using Dark Reader on a website

You can use Dark Reader to enable dark mode on your website!

- Install the package from NPM (`npm install darkreader`)
- or build from the source code (`npm run api`)
- or include the script via a CDN such as [unpkg](https://unpkg.com/darkreader/) or [jsDelivr](https://www.jsdelivr.com/package/npm/darkreader)

Then you can use the following code to control Dark Reader's API:
```javascript
DarkReader.enable({
    brightness: 100,
    contrast: 90,
    sepia: 10
});

DarkReader.disable();

// Enable when the system color scheme is dark.
DarkReader.auto({
    brightness: 100,
    contrast: 90,
    sepia: 10
});

// Stop watching for the system color scheme.
DarkReader.auto(false);

// Get the generated CSS of Dark Reader returned as a string.
const CSS = await DarkReader.exportGeneratedCSS();

// Check if Dark Reader is enabled.
const isEnabled = DarkReader.isEnabled();
```

... or if you are using ES modules:

```javascript
import {
    enable as enableDarkMode,
    disable as disableDarkMode,
    auto as followSystemColorScheme,
    exportGeneratedCSS as collectCSS,
    isEnabled as isDarkReaderEnabled
} from 'darkreader';

enableDarkMode({
    brightness: 100,
    contrast: 90,
    sepia: 10,
});

disableDarkMode();

followSystemColorScheme();

const CSS = await collectCSS();

const isEnabled = isDarkReaderEnabled();
```

Be aware that Dark Reader will add the `chrome` object onto the `window` object. These are to stub certain functions that the code will use. They originate from the webextension-api.

## Site fixes

Automatically syncing the site fixes for every Dark Reader user was disabled because the GitHub team does not allow using GitHub as a content delivery network (CDN). The storage of these files would be expensive, and making requests to other resources would look suspicious. Each new release of Dark Reader will include the new changes.

However, this can be manually enabled with the following steps:

1. Click on the Dark Reader extension icon.
2. Go to `Settings` (in the old design: `More` -> `All settings`) -> `Advanced` and enable the `Synchronize sites fixes` setting.

To force a synchronization of the sites fixes (when the corresponding setting is enabled), perform the following steps:

1. Click on the Dark Reader extension icon.
2. Go to `Settings` -> `Advanced` -> `Dev tools`.
3. For each "Editor" section, click on `Reset changes`, confirm with `OK`, and then click on `Apply`. Afterwards, close the developer tools window and reload the desired page(s).

## Enable Dark Reader on restricted pages on Mozilla Firefox

By default, Dark Reader does not work on some websites due to **security restrictions** enforced by Mozilla.

The following instructions will guide you on how to disable those restrictions.

**Proceed with caution. This exposes you to a security risk if you do not know what you are doing.**

**Be sure that you do not have any suspicious or malicious-looking extension installed before proceeding.**

**These settings will apply to all extensions, and not just Dark Reader.**

Step 1: change Dark Reader's settings.

1. Click on the Dark Reader extension icon.
2. Go to `Settings` (in the old design: `More` -> `All settings`) -> `Advanced` and enable the `Enable on restricted pages` setting.

Step 2: change Firefox's settings.

- Type `about:config` in the address bar and press Enter.
  - A warning page may appear. Click `Accept the Risk and Continue` to proceed.
- Search for and set `extensions.webextensions.restrictedDomains` to an empty value (if the preference does not exist, create it with `String` as the type).
- Set `privacy.resistFingerprinting.block_mozAddonManager` to `true` (if the preference does not exist, create it with `Boolean` as the type).

After changing the necessary settings for both Dark Reader and Firefox, reload the desired page(s).

**If you had previously changed any of the following preferences, please reset them to their default values as they are only related to security and are not necessary for Dark Reader to work on restricted websites.**
To reset them, click on the reset (or delete icon, if present) icon at the most-right corner of the preference line in `about:config`.
- `extensions.webextensions.addons-restricted-domains@mozilla.com.disabled`
- `extensions.quarantinedDomains.enabled`
- `extensions.quarantinedDomains.list`

### Clarification about quarantined domains ("Run on sites with restrictions" option)
<details><summary>Quarantined domains and Dark Reader — an explanation</summary>

The option "Run on sites with restrictions", present for some extensions, is only related to quarantined domains and is not needed for Dark Reader to work on restricted websites. In the context of Firefox's source code, "restricted domains" and "quarantined domains" are two separate things.

**The "restricted domains" list** (controlled by the preference `extensions.webextensions.restrictedDomains`) is the same for all users. It will restrict *all* user-installed extensions (without exceptions) from running on the specified websites. The list is controlled by Mozilla, and, as of December 2024, the list only contains Mozilla-owned domains. Sites that are not on that list will not be affected by those restrictions (meaning that the extensions will be able to run normally).

**The "quarantined domains" list** (controlled by the preferences `extensions.quarantinedDomains.enabled` and `extensions.quarantinedDomains.list`) contains domains that will run extensions normally, but if Firefox detects suspicious activity from a particular extension it will block that extension on those specific websites. The list is controlled by Mozilla, and, as of December 2024, the list only contains domains related to Internet banking in Brazil. For more information about quarantined domains, see "[Why are some add-ons not allowed on sites restricted by Mozilla?](https://support.mozilla.org/en-US/kb/quarantined-domains)".

For Dark Reader, the option "Run on sites with restrictions" is not shown because Dark Reader is a [Recommended](https://support.mozilla.org/en-US/kb/recommended-extensions-program) extension by Mozilla. (The "Recommended" status is only relevant for "quarantined domains", and does not affect "restricted domains".)

The fact that it is a Recommended extension means that it meets the "highest standards of security, functionality, and user experience". The quarantined domains are only related to extension security. Because Dark Reader is considered secure by Mozilla, that option is not shown, meaning **it will always run even on quarantined domains** (but will still obey the "restricted domains" list if it is not empty).

Regarding quarantined domains specifically, there is this [comment from Firefox's source code](https://searchfox.org/mozilla-central/rev/1838f847aa3bf909c3d34a94a8f0cd7e37fca086/toolkit/components/extensions/Extension.sys.mjs#3470-3471):

```
// Privileged extensions and any extensions with a recommendation state are
// exempt from the quarantined domains.
```

A simple way to recapitulate all this information is: "restricted domains" exist to protect Mozilla-owned sites (no user-installed extension will run on them, without exceptions), while "quarantined domains" are meant to protect users from malicious extensions (and it doesn't apply to Dark Reader because it is a Recommended extension).

</details>

<h2 align="center">Contributors</h2>
<br/>
<h3 align="center"><strong>Thank you to all our contributors! Dark Reader exists thanks to you.</strong></h3>
<br/>
<br/>
<p align="center"><a rel="noreferrer noopener" href="https://github.com/darkreader/darkreader/graphs/contributors/"><img src="https://opencollective.com/darkreader/contributors.svg?width=890&button=false"/></a></p>

<h2 align="center">Backers</h2>
<br/>
<h3 align="center"><strong>Thank you to all our generous backers! </strong>Support Dark Reader by <a rel="noreferrer noopener" href="https://opencollective.com/darkreader" target="_blank">becoming a backer</a>.</h3>
<br/>
<br/>
<p align="center"><a rel="noreferrer noopener" href="https://opencollective.com/darkreader#backers" target="_blank"><img src="https://opencollective.com/darkreader/backers.svg?width=890&limit=1000"></a></p>

<h2 align="center">Sponsors</h2>
<p>Does your company use Dark Reader? Please ask your manager or the marketing team if your company would be interested in supporting our project. Your support will allow the maintainers to dedicate more time to maintenance and creating new features for everyone. Also, your company's logo will show on <a rel="noreferrer noopener" href="https://github.com/darkreader/darkreader#sponsors" target="_blank">GitHub</a>. Who doesn't want a little extra exposure? <a rel="noreferrer noopener" href="https://opencollective.com/darkreader" target="_blank">Here's the info</a>.</p>

<h3 align="center"><strong>Thank you to all our wonderful sponsors!</strong></h3>
<br/>
<br/>
<a href="https://opencollective.com/darkreader/sponsor/0/website" target="_blank" rel="noreferrer noopener"><img src="https://opencollective.com/darkreader/sponsor/0/avatar.svg"></a>
<a href="https://opencollective.com/darkreader/sponsor/1/website" target="_blank" rel="noreferrer noopener"><img src="https://opencollective.com/darkreader/sponsor/1/avatar.svg"></a>
<a href="https://opencollective.com/darkreader/sponsor/2/website" target="_blank" rel="noreferrer noopener"><img src="https://opencollective.com/darkreader/sponsor/2/avatar.svg"></a>
<a href="https://opencollective.com/darkreader/sponsor/3/website" target="_blank" rel="noreferrer noopener"><img src="https://opencollective.com/darkreader/sponsor/3/avatar.svg"></a>
<a href="https://opencollective.com/darkreader/sponsor/4/website" target="_blank" rel="noreferrer noopener"><img src="https://opencollective.com/darkreader/sponsor/4/avatar.svg"></a>
<a href="https://opencollective.com/darkreader/sponsor/5/website" target="_blank" rel="noreferrer noopener"><img src="https://opencollective.com/darkreader/sponsor/5/avatar.svg"></a>
<a href="https://opencollective.com/darkreader/sponsor/6/website" target="_blank" rel="noreferrer noopener"><img src="https://opencollective.com/darkreader/sponsor/6/avatar.svg"></a>
<a href="https://opencollective.com/darkreader/sponsor/7/website" target="_blank" rel="noreferrer noopener"><img src="https://opencollective.com/darkreader/sponsor/7/avatar.svg"></a>
<a href="https://opencollective.com/darkreader/sponsor/8/website" target="_blank" rel="noreferrer noopener"><img src="https://opencollective.com/darkreader/sponsor/8/avatar.svg"></a>
<a href="https://opencollective.com/darkreader/sponsor/9/website" target="_blank" rel="noreferrer noopener"><img src="https://opencollective.com/darkreader/sponsor/9/avatar.svg"></a>
<a href="https://opencollective.com/darkreader/sponsor/10/website" target="_blank" rel="noreferrer noopener"><img src="https://opencollective.com/darkreader/sponsor/10/avatar.svg"></a>
