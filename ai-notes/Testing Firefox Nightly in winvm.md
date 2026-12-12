# Testing Firefox Nightly in winvm

How the 2026-12 "pages randomly go light" investigation ran Dark Reader in Firefox Nightly on Windows. The VM tool is `~/code/system/winvm` (README there); `W=~/code/system/winvm/result/bin/winvm`, `ssh -F ~/vm/winvm/ssh_config winvm`.

- Install: rsync `~/trash/firefox-NNN.0a1.en-US.win64.installer.exe` to the guest's `~/ffrepro/`, `chmod a+rx` it (else "Access is denied"), then in that directory run PowerShell's `Start-Process -FilePath .\firefox-NNN.0a1.en-US.win64.installer.exe -ArgumentList "/S","/InstallDirectoryPath=C:\ffn" -Verb RunAs -Wait` (mind the quoting when passing it through ssh and bash).
- XPI: `node tasks/cli.js build --firefox --release` makes `build/release/darkreader-firefox.xpi`. To get "Use system color scheme" without clicking, first set `automation` in `src/defaults.ts` to `enabled: true, mode: AutomationMode.SYSTEM` (saved settings in a reused profile win over defaults).
- Profile `C:\ffprof`: the XPI goes to `extensions\addon@darkreader.org.xpi`; `user.js` has `user_pref("xpinstall.signatures.required", false);`, `user_pref("extensions.autoDisableScopes", 0);` (else the add-on starts disabled), and `user_pref("extensions.startupScanScopes", 15);` (else a replaced XPI isn't picked up on restart).
- Start: `$W gui env MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 /cygdrive/c/ffn/firefox.exe -profile 'C:\ffprof' -marionette -no-remote`. Without that variable, Marionette refuses the chrome context.
- Drive it: `ssh -F ~/vm/winvm/ssh_config -f -N -L 2828:127.0.0.1:2828 winvm`, then speak Marionette: frames are `BYTES:JSON` (UTF-8 byte length); the server first sends a greeting; send `WebDriver:NewSession` before anything else; commands are `[0, id, "Name", params]`, replies `[1, id, error, result]`. `Marionette:SetContext {value: "chrome"}` + `WebDriver:ExecuteScript` gives privileged JS (prefs, `gBrowser`, `AddonManager`); `Marionette:Quit {flags: ["eAttemptQuit"]}` quits.
- Logs out of the extension: `fetch('http://10.0.2.2:PORT/...', {method: 'POST', body})` from the background page reaches a server on the host's 127.0.0.1.
- Windows color scheme: setting the DWORD `AppsUseLightTheme` (0 dark, 1 light) under `HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize` is enough; Firefox notices it without a WM_SETTINGCHANGE broadcast. (`Add-Type` failed over SSH, trying to write a temporary file in `C:\WINDOWS`.)
- The bug (upstream #16231): with the system dark and automation on "Use system color scheme" (On/Off), open a plain page, then a page with `<meta name="color-scheme" content="light">` in another tab; before the fix, every tab went light, and the next plain page switched them back.

Findings that may matter again:

- Nightly's (and Developer Edition's) `layout.css.prefers-color-scheme.meta-tag.enabled` makes a page's first valid `<meta name="color-scheme">` decide its `prefers-color-scheme` on screen when it declares only light or only dark.
- The background page's `matchMedia('(prefers-color-scheme: dark)')` follows the OS/browser theme live (the 2019 Firefox bug behind content-script color scheme reports is gone in 164), but not the "Website appearance" pref `layout.css.prefers-color-scheme.content-override`, which pages follow.
