# Tauri 2 with Svelte 5, TypeScript and Vite, with HTTP in Rust

One codebase ships a desktop app and an Android app. Tauri 2 packages both
and runs the Rust side. Svelte 5 draws the UI in the system WebView.
Requests to the bus website run in Rust with `reqwest` and a cookie store,
so the CSRF flow works without CORS limits and without a server of our own.

| Part | Role in this app |
|---|---|
| Tauri 2 | Builds the desktop executable and the Android APK. Its Rust side calls the bus website, keeps the `csrftoken`, parses the JSON, and hands clean data to the UI. |
| Svelte 5 | Draws the route list, the stops, the ETA text (`5分`, `即將進站`) and cancelled trips. The screen updates when the data changes. |
| TypeScript | The language of the Svelte code: JavaScript with type checks, so a wrong type fails at build time instead of at run time. |
| Vite | A build tool used only during development. It reloads the UI on save and bundles the Svelte and TypeScript code into a small web bundle that Tauri packs into the app. Users never see it. |

## Considered options

- React. It was 48% of 278 sampled GitHub repos with a Tauri Android
  project, but in js-framework-benchmark (2026-12-02 data) it was the
  slowest and largest of the candidates: CPU 1.88× the fastest, 51 KB
  brotli, 229 ms first paint, against Svelte's 1.24×, 9.7 KB and 62 ms.
- Solid. Slightly faster than Svelte, but only 2% of the sample, so fewer
  examples and answers exist.
- A Rust UI in the WebView (Leptos, Dioxus). It still renders through the
  WebView, painted first later (233 ms and 536 ms), and was 1% of the
  sample.
- A shared Rust core with native Kotlin UI. It needs a second UI codebase.
- A web app with a small backend. A browser cannot send the site's CSRF
  cookie across origins, so it would need a server we host.

## Consequences

Android only for now. An iOS build needs macOS and Xcode, and the owner
works on Linux.
