# Taoba verification map

This directory is the maintained source for verifying what a Taoba user can
see and do on the desktop build. Read this index before driving the app,
then use the matching feature file as the recipe.

## Baseline preconditions

- Node from `engines` is on `PATH`, and the prerequisites in `../SKILL.md`
  are installed.
- A fresh run dir: `RUN=<scratch dir>/verify-<ticket>`, then
  `$H launch $RUN` prints `ready: display :<n>, port <n>`.
- `$H doctor $RUN` prints `ok: 桃吧！ …, build matches the working tree`.
- App data starts empty (the run's own XDG dirs).
- Never drive an instance that was not started by this run.

## Driving conventions

- `H=.claude/skills/verify-taoba/taoba-verify`, run from the repo root in
  `bash`.
- Handles are XPath over visible text and semantic elements (`h1`, `dt`,
  buttons by label). No class names, no positions.
- `wait` for a state before `text` reads it.
- Treat every command as literal. Keep quoted text unchanged, including
  full-width punctuation.

## Proof and skip reporting

- Capture the action and the resulting state with `snapshot` and `shot`
  into `$RUN/evidence/`.
- Name artifacts `<feature-id>-<step>.png|txt`, so each one says which
  feature and entry point it proves.
- Report an unreachable path with the command that failed and the unmet
  precondition.
- Do not report an entry point as verified through a different one.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the
user-visible behaviour, then four H2 sections in this order:
`Sub-features`, `How to get to it (user POV)`,
`Driving it with taoba-verify`, `Gotchas`.

## Features

- [About screen](./about.md): version, data source and map attribution.
- [Search](./search.md): find a route by number or a Station by name.
- [Favorites](./favorites.md): star a route at a Station, the 最愛 tab.
- [Station view](./station.md): a Station's routes with live ETAs.
- [Nearby](./nearby.md): nearby Stations in the 附近 tab.
- [Route view](./route.md): a route's line, buses and Stops.
- [Evidence panel](./evidence.md): a row's ETA checked against the buses.
- [Trip changes](./trip-changes.md): cancelled Trips and 今日停駛.
- [Failures](./failures.md): failure reasons and stale data.

Add a file here in the same ticket that ships a feature.
