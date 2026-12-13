---
name: verify-taoba
description: Launch the Taoba (桃吧！) desktop app headless on Linux, drive its UI like a user through tauri-driver/WebDriver, and capture screenshots and text as proof. Use when a ticket asks to verify, demo, screenshot or prove app behaviour, or when comparing a screen with the canvas boards.
---

# Verify Taoba

Taoba is a Tauri 2 app. Its Svelte UI runs in a WebKitGTK web view and calls
Rust commands. This skill drives the real desktop build on a private Xvfb
display. Every window opens on that display and none on the owner's desktop
(see "Headless only" in `docs/agents/coding-standards.md`).

Every step goes through one helper, `taoba-verify`, run from the repo root:

```sh
H=.agents/skills/verify-taoba/taoba-verify
RUN=<scratch dir>/verify-<ticket>  # a new, empty dir per run
```

`taoba-verify` with no arguments prints its usage. Each command exits 0 on
success, 1 with a `taoba-verify <command>: <reason>` line on failure, and 2
on bad usage.

This skill drives the desktop app only. Android is checked on a phone over
`adb`, with the Android SDK in `~/Android/Sdk` (set `ANDROID_HOME` yourself).
It also does not cover the packaged `.deb`, `.rpm` and pacman builds.

## Prerequisites

Check once per machine; `launch` fails without them.

- `~/.cargo/bin/tauri-driver` (`cargo install tauri-driver --locked`).
- `/usr/bin/WebKitWebDriver`. On Arch it ships in `webkitgtk-6.0`, not in
  `webkit2gtk-4.1`.
- `Xvfb` (xorg-server-xvfb).
- Node matching `package.json` `engines` on `PATH`. The owner's default node
  is 20.18 and too old; use `export PATH="$(mise where node@24)/bin:$PATH"`.

## Launch

```sh
$H launch $RUN [light|dark]
```

It does, in order:

1. Builds a debug app with the UI embedded
   (`npm run tauri build -- --debug --no-bundle`, log in `$RUN/logs/build.log`)
   and copies the binary to `$RUN/taoba`, so a later rebuild can't swap it.
2. Starts Xvfb on the first free display from `:99` up.
3. Starts `tauri-driver` on free ports, in its own process group, with
   `XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `XDG_CACHE_HOME` inside
   `$RUN/home/`. The app starts with empty data. The owner's fonts and
   fontconfig are linked in, so text renders as on the desktop.
4. Opens a WebDriver session on the app and waits until the window title is
   `桃吧！`.

With `light` or `dark`, the app gets `GTK_THEME=Adwaita` or `Adwaita:dark`
and no session bus, so WebKit reports that theme as `prefers-color-scheme`.
Without the argument, the app follows the owner's desktop portal (dark
today).

`launch` is done when it prints `ready: display :99, port <n>`. The first
build takes minutes; later ones take seconds. Several runs can work side by
side, because each gets its own display, ports, data dirs and binary copy.
Drive only the instance your run started, never another run's.

## Doctor

```sh
$H doctor $RUN
```

`doctor` is read-only. It checks that this run's Xvfb and tauri-driver are
alive, the session answers, the window title is `桃吧！`, and the working
tree has not changed since launch. On `source changed since launch`, stop
and launch again, because the running build no longer matches the code. Run
`doctor` first whenever anything looks off.

## Drive

All element handles are XPath, written from what the user sees: headings,
labels and visible text. Avoid class names and positions.

```sh
$H wait  $RUN '<xpath>' [seconds]   # default 20 s
$H text  $RUN '<xpath>'             # prints each match's visible text
$H click $RUN '<xpath>'             # clicks the first match
$H type  $RUN '<xpath>' '<text>'    # types into the first match
$H clear $RUN '<xpath>'             # empties the first matching input
```

`type` appends to what the box holds, so run `clear` before typing a new
search text. WebDriver's own clear fires no input event, so `clear` also
types a space and deletes it. The app then sees the empty box.

```sh
$H size  $RUN 390x844               # resize the window; 1280x800 at launch
```

The app switches to the phone layout below 960 px wide. Xvfb's screen is
1280×900, so a phone height of 844 fits.

- Wait for the state before you read it. Data from a Rust command arrives
  after the first paint. For example, the version shows `…` until
  `app_info` returns.
- Put the condition in the XPath, for example
  `//dt[.="版本"]/following-sibling::dd[1][normalize-space(.)!="…"]`.
- Name the element in the XPath, for example
  `//span[contains(.,"秒前更新")]`. `//*[contains(.,"…")]` also matches
  every ancestor, so `text` prints the whole page.
- Run commands from `bash`. zsh treats `$VAR[...]` as a subscript and
  breaks XPath built from a variable.

The per-feature recipes are in [`features/`](features/README.md).

## Evidence

```sh
$H snapshot $RUN $RUN/evidence/<feature>-<step>.txt   # title + visible text
$H shot     $RUN $RUN/evidence/<feature>-<step>.png   # web view, window size
```

Proof standards:

- Drive the real user path: what a user clicks and reads. No test-only
  hooks, no JavaScript that sets state.
- Capture the action and the resulting state. Take a snapshot or shot before
  and after the step, not just the end screen.
- Check side effects. When a feature writes app data, list the files under
  `$RUN/home/` before `stop` removes them.
- Put a UI ticket's screenshot next to the named canvas board for visual
  comparison. Colours and type must come from the tokens.
- Stay inside the project's limit of a few requests a minute, because the
  app talks to the live ebus site. No loops of relaunches, no polling
  scripts.

## Cleanup

```sh
$H stop $RUN
```

`stop` ends the WebDriver session and kills the process groups `launch`
recorded: tauri-driver, WebKitWebDriver, the app and Xvfb. Kill only those
groups, never by process name. `stop` deletes `$RUN/home/`, the binary copy
and `state.json`, and keeps `$RUN/evidence/` and `$RUN/logs/`.

Run `stop` after failed attempts too. If `launch` failed halfway, `stop`
still cleans up what it recorded.

`launch` refuses a dir that still has `state.json`. To relaunch with saved
app data, copy it out before `stop` (see
[favorites.md](features/favorites.md)).

## Gotchas

- Let the helper pick the Xvfb display. It starts at `:99` and skips
  displays with a lock or socket file. Never let Xvfb pick its own display
  with `-displayfd` alone. On this Hyprland desktop it took `:0` and
  unlinked Xwayland's `/tmp/.X11-unix/X0`, so new X apps could not start.
- Screenshot the build `launch` makes, not `tauri dev`. The first page load
  of `tauri dev` can come back unstyled, and its vite server outlives the
  app.
- WebKitWebDriver warns `MESA-EGL: DRI3 error` in `logs/driver.log`. The
  warning is harmless on Xvfb.
