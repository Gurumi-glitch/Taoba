# Coding standards

A change is finished when `scripts/gate.sh` passes. It runs the formatters,
linters, type checks, tests and the project's pattern checks; their error
messages name the fix. This file holds only what no check can catch.

## Writing and designing code

The owner does not review every change, so these hold for every agent and go
into every implementer brief. They come from Linus Torvalds' eventfs email:
"you copied that function without understanding why it does what it does".

- **Real problem first.** Every module, setting, branch and abstraction traces
  to a stated request, an acceptance case or a reproduced bug (file:line or a
  failing test). Anything without a source goes on a cut list the owner sees,
  not into the code.
- **Read before you reuse.** Before importing or copying an existing function,
  read all of it and pin the assumption you rely on with a test. A function
  that almost fits is used as is or not at all.
- **Port behaviour, not lines.** When porting, start from real input and
  output fixtures. Keep a branch only if you can name why it exists and
  something consumes its output. Never carry over a heuristic you cannot
  explain.
- **No layer over a known thing.** Call the existing tool, library or function
  directly: no thin wrappers, renamed re-exports or new settings that
  duplicate existing ones.
- **Fix the cause.** When a fix grows into a list of special cases, stop and
  find the input that makes the list necessary.
- **Simple version first.** Ship the plain version (serial over parallel, one
  path over configurable ones). Add complexity only when a case fails, and
  cite that failure.
- **Report what you cut.** When you skip or remove something by these rules,
  say so in one line so the owner can overrule it.

## General

- A function you add or rewrite does one thing in about 48 lines with at most
  10 locals. Split it into helpers whose names say what they do.
- Module-level names are descriptive; local names are short when they cannot be
  misread. No types in names. Say primary/replica and allowlist/denylist.
- Shared cleanup runs in one place (a guard or `try`/`finally`), not at every
  exit.
- A predicate (`isReady`, `is_ready`) returns a bool. An action reports failure
  as an error, never as a bool that means it succeeded.
- A recoverable condition gets recovery or a reported error. A condition that
  should never happen logs a warning once, not on every occurrence.

## Project rules

- The ebus site's API is undocumented and can change without notice. Parse each
  response into a named Rust type inside the ebus client, so an API change is a
  one-module fix. Live response samples are in `samples/`.
- The app is for personal, non-commercial use only.
- Secrets and keys live in environment variables or a git-ignored file, never
  in source.
- Tauri generates `src-tauri/gen/`. Never edit it by hand.
- UI values come from `docs/design/tokens.css`. Add a new value to the 桃園公車
  design system first, then copy it here as `docs/design/SOURCE.md` describes.

## Headless only

Work never opens a window on the owner's desktop.

- Desktop app: launch, drive and screenshot it with the `verify-taoba` skill.
  Do not screenshot `tauri dev`, because its first page load can come back
  without styles.
- Browsers: headless mode only.
- Android: the emulator runs with `-no-window`; take screenshots with
  `adb exec-out screencap -p`. The owner runs checks on the real phone.

## Comments and names

- In `ebus.rs` and `basemap.ts`, comment only what the external API does that
  the code cannot show, one short line per fact.
- Rust has no magic-number lint, so a literal that carries meaning becomes a
  constant whose name says what it is.
- Follow `GLOSSARY.md` for domain terms.

## Rust

- Keep `#[cfg(...)]` at module boundaries or on whole functions. Desktop and
  Android differences live in one module each.
- State static invariants with `const { assert!(...); }`.
- An action that can fail returns `Result<T, E>`. A lookup returns `Option<T>`
  or `Result<Option<T>, E>`.
- An enum sent to the UI uses struct variants (`Minutes { value: u32 }`) and has
  a test that serializes every variant, listed with `strum::EnumIter`. serde
  rejects some tagged shapes only at runtime.
- Write an `enum` or a plain function before a `macro_rules!`. A macro never
  hides `return` or `break`.
- A polling loop logs on state changes, or once per failure streak.

## TypeScript and Svelte

- Model variants as discriminated unions with a `kind` literal, not a bag of
  optional fields.
- Data from outside that is not a Tauri command result is `unknown` until it is
  parsed. Narrow with a discriminant `switch`, then `in`, then `typeof` or
  `instanceof`, then a type guard named `isX` or `hasX` that verifies every
  claim it makes.
- Use `satisfies` to check a value without widening its literal types. Derive
  types with `Pick`, `Omit`, `ReturnType`, `Awaited` and `typeof` before you
  declare a new interface.
- Pass an object, not positional arguments, when a function takes two or more
  values of the same type.
- Compute display text in `$derived`, not inline in the markup.
- Test with the real framework. Mock only what cannot run locally, such as the
  live site.

## Mistakes not to repeat

Reviews and agents' own failed runs caught these, in this project and in an
earlier Rust one. The implementer reads this list before writing code, and
the reviewer checks the diff against it.

- One user-visible message built in two places. Build it in one function,
  `Display` impl or error variant. Text that names a limit (`30 秒`) is built
  from the constant that sets it.
- A tuple of two or more domain values in a field or return type. Make it a
  named struct. A struct literal repeated at three call sites gets a
  constructor.
- A field or parameter added to production code only so a test can read it.
  Test through observable state instead.
- A background job that vanished treated as one still running. Handle "no
  result yet" and "worker gone" as separate cases, and show an error for the
  second.
- A refusal that exists only in the UI. The action itself checks the condition
  and returns a typed error.
- A `Vec` used as a set. Add through one function that skips duplicates, or use
  a `BTreeSet`.
- A write through a lookup that can miss (`map.get_mut(id).map(...)`). Route
  such writes through one helper that logs the miss with `warn!`.
- A confirmation that reads the current selection when the user confirms.
  Store the id the prompt was opened for, and act on that id.
- One busy flag shared by several background jobs. Count jobs in flight, or
  keep one flag per job kind.
- A background result applied to whatever screen is current. Each request
  carries the route id, or a generation number that a switch bumps, and an
  outdated result is dropped.
- A user action gated by a fetch-once flag. Refresh always fetches. Cached data
  only fills the screen until the fetch returns.
- Follow-up work that runs only on the success path. When an action can change
  state before it fails, run the follow-up on the error path too.
- A second way to close a view that skips the close function. Route every way
  to close through that function.
- A new test helper beside an existing one. Extend the one that exists.
- A test that asserts on the first sign of background work. Wait, with a
  deadline, for the finished state the assertion reads.
- An invariant stated in a doc but held by public fields. Make the fields
  private and give them one writer that keeps the invariant.
- A removed or renamed UI element still named elsewhere. `grep -rn` its name
  across `src/`, `src-tauri/`, `docs/` and `README.md`, and fix every hit in the
  same change.
- A README claim not checked against the code. Read every gesture, condition
  and default from the code before writing it down.
- A public function whose last production caller was removed. Remove it and the
  test lines that only exercise it.
- One screen's block (snapshot, close, back entry) copied for the next screen.
  Add the screen as one entry in the table that already drives the others.
- A fix made in one caller of a shared function and not in the others. When a
  bug's cause sits in how a shared function is called, grep every caller.
- A Svelte `$state` value written from an `$effect` that also reads it, which
  loops until `effect_update_depth_exceeded`. Keep such a registry in a plain
  variable and expose only what must react.
- Pointer capture taken on `pointerdown`, so Chromium sends the click to the
  capturing element and no tap lands. Capture once a move becomes a drag, and
  check taps in headless Chromium, since jsdom does not show this.
- A per-gesture flag reset only on the path that may not run (a touch drag
  ends with no click). Reset it on every `pointerdown`.
- A test that passes bindable props through a spread or a plain getter and
  setter object; the component never sees its writes. Use a `$state` props
  object in a `.svelte.test.ts` file, or the getter and setter in the literal
  given to `render`.
- A clean auto-merge that kept both branches' declaration of one name, or a
  shared constant one branch changed for its own element. After any merge run
  the gate, grep for names both branches added, and check every user of a
  constant either side changed. Give each drawn element its own constant.
- A design-system rule overridden with a selector that only ties it, which
  loses because Svelte scopes with `:where()`. Match or exceed the design
  system's own classes and check the box in Chromium.
- A mounted component that starts calling a new command, while other tests'
  `mockIPC` handlers answer it with nothing. Add the command to every
  `mockIPC` handler (`grep -rn mockIPC src`) and to `scripts/map-bench.mjs`.
- A filtered `cargo test` run, after which ts-rs rewrote `src/lib/bindings`
  with only the types whose tests ran. Run the whole suite, or restore
  `src/lib/bindings` from HEAD, before the gate.
- An assertion on the entry order of a record keyed by ids such as route
  numbers; integer-like keys sort first. Assert lookups, not order.
- HTML overlays placed inside the MapLibre container, which sets its own
  Helvetica font. Such an overlay sets `font-family: var(--font-sans)`.
- A format-change test that broke data the code never reads, so it guarded
  nothing. Mutate fixture data the code under test parses, and see the test
  fail once.
- `--` written inside an Android XML resource comment; aapt rejects it and the
  APK build fails. Name a token without its dashes there.
- A Vitest test that imports a `.css` file with `?raw`; Vitest hands it an
  empty string. Read such files with `node:fs`.
- A map framing, grouping or bubble change judged by unit tests alone, with
  one-letter names in the fixtures. Re-shoot the screen with real names from
  the golden stub and look: count bubbles, read the plates.
- A `z-index` given to a map overlay while the map has no stacking context of
  its own, so the overlay drew over the sheet. Set `isolation: isolate` on the
  map container first, and look at a shot with the sheet up.
- A tuple returned bare from a `flatMap` callback, which flattened the tuple
  itself. Return `[tuple]`.
- A map event listener reading a component prop that can be gone by the time
  the event fires. Capture what the listener reads in the effect that
  registers it.
- A size read from the DOM (`clientHeight`, `bind:clientWidth`) in code the
  App tests run; jsdom reports 0 or has no `ResizeObserver`. Use CSS container
  units, or measure from the window.
- A test written after its code, which passed at once and so was never seen
  to guard anything. Build one slice at a time, test first. When a test passes
  on its first run, break the line it guards, confirm the break landed
  (`grep -c`; the formatter may have reflowed the line), and see it fail.
- A text query (`getByText`, `findByText`) that assumes the text appears once,
  broken when a live region or a second row repeats it. Query by role and
  name, or within the element that holds the text.
- Data another view reads, built inside a component that can unmount. When
  the component goes, the value freezes at its last state. Build it in the
  parent that outlives every view reading it.
- A domain rule (which bus a Wait follows, a Stop's index on a Direction)
  written again in a second file. Grep for the rule before writing it; when
  two branches land the same rule, keep one at merge.
- A size or colour copied from a board's inline style into component CSS.
  Use the token or type class the board's value comes from, and add a new
  value to `docs/design/tokens.css` first.
- An element moved with a transform whose box still covers what sits below
  it, so it takes taps meant for that element. Clip its container with
  `overflow: hidden`, and check the taps in headless Chromium, since jsdom
  does not show this.
- Computed pixel values stored in a `Uint8Array`, which wraps values outside
  0–255. Use `Uint8ClampedArray`.
- A local class named like a global type class (`eta`, `title`,
  `heading`), so the element also takes that type's font. Give a local
  class a name no type class or `tb-` class uses.
- A deliberate break meant to freeze a value that still left it reactive
  (`$state.snapshot` inside `{#key}`), so the test passed and proved nothing.
  A freeze break cuts reactivity, for example with `untrack`.
- A fixture's described geometry taken on trust, such as a bus "1.2 km down
  the line" that sat 1.2 km off it. Before a test rests on a fixture's
  position, compute its distance to the line and to the Stops.
- The nearest Stop searched over every Stop ahead, which jumps to the other
  pass of the same road on a back-and-forth or circular Route. Walk forward
  from the known Stop and take the first one the position stops getting
  closer to.
- A skipped step recorded as done, under a key that leaves out something the
  step depends on: a map frame skipped for lack of room was never retried after
  the layout changed. Record the step only once it ran, and key it on every
  input it reads.
- A doc line that lists what a command leaves out ("every CI check but the
  secret scan and audit"), which missed one and goes stale with each new
  workflow. Name the file that defines what the command runs (`ci.yml`).
- A variable set for a repeated literal but used in only some of its copies:
  a tool version written three times beside a `name` that held it. Use the
  variable everywhere or not at all.
- Two independent checks as steps of one CI job, so the first failure skips
  the second and hides its result. Give the later step
  `if: ${{ !cancelled() }}`, or split the job.
- A `git commit --fixup` on a branch; the commit-msg hook rejects the
  `fixup!` header. Amend the last commit, or redo the branch's commits.
- A CSP or other `tauri.conf.json` security change checked in `tauri dev`,
  which serves the UI from Vite without the CSP. Check it in the built app
  with `verify-taoba`.
- A lock held across a wait whose length depends on the holder's priority,
  such as a request slot. A tap queued on the lock inherits a cross-check's
  wait. Share the work in flight instead, as `ask_once` does, and let a
  caller join only work waiting at its own priority or higher.
- Work another caller may already have done (a session reload) that takes a
  request slot before it checks whether it is still needed. Check before
  taking the slot, and again before sending.
- Readings remembered by identity alone (a plate), with no time bound, so two
  reads an hour apart count as one sequence. Store when each was read, and
  start over after a gap longer than any refresh interval.
- A failed request that keeps nothing, so every refresh asks again and spends
  the budget the screen's own refresh needs. Keep the failure with a retry
  time, and keep the last known answer until then.
- An age or a rate window measured with `std::time::Instant` or
  `tokio::time::Instant`, which stop in deep sleep on Linux and Android. Read
  the client's `SystemClock` (`ebus/schedule.rs`), which counts sleep.
- A `catch` that rethrows rejections it does not recognise, leaving a loading
  state on screen forever. Every rejection ends the loading state; turn
  unknown ones into the app-failure message with `commandErrorOf`.
- A test that asserts on wall-clock time (`elapsed < 2 s`); it fails on a
  loaded machine. Drive the fake clock instead.
- A ticket line that changes behaviour an earlier owner decision set, written
  without looking for that decision. Before writing or following a line that
  changes existing behaviour, find the commit that set it (`git log -S`) and
  read its reason.

## Performance

A change made for performance states numbers before and after, measured on a
release build, on desktop and on the Android test phone.

On desktop, run `scripts/bench.sh baseline` on a clean tree before the work
and `scripts/bench.sh compare` after it, on the same machine. `compare` runs
the gate and writes `src-tauri/target/bench/report.md`. On 2026-12-11 one
request to the live site took 270 to 1440 ms and our own Rust code took under
2 ms, so a faster Rust path alone does not shorten a rider's wait.

The same script times the Map on the built UI in headless Chromium, with IPC
answered from the golden files: opening with an empty and with a filled tile
cache, one zoom step, one zoom step without animation onto tiles already in
the tile cache, and frame time while panning with route 1's line and buses
on the Map.
The `basemap` protocol does not exist in Chromium, so a stand-in answers its
URLs the way the Rust side does: from a tile folder that starts empty each run,
fetching a missing tile from NLSC. NLSC is replayed from tiles recorded once
under `src-tauri/target/bench/nlsc/`, each answered after `NLSC_LATENCY_MS`,
the warm NLSC latency measured on 2026-12-11. `node scripts/map-bench.mjs
record` records them from the live site, and a tile missing from the recording
fails the run with its URL. The empty-cache open and both zoom rows report the
tile count; the empty-cache open and the animated zoom also report the slowest
tile.

A performance ticket names the bench case that isolates its change, and any
prototype for it measures that same case.

The golden test pins each command's output to `src-tauri/golden/`. Rewrite
those files with `UPDATE_GOLDEN=1 cargo test` only when the output is meant to
change.
