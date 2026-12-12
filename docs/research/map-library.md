# Which map library draws the map in the WebView? (issue #7)

Researched 2026-12-10. Targets: Tauri 2 on Android (Android System WebView, Chromium) and Linux desktop (WebKitGTK, webkit2gtk-4.1).

## Recommendation

**MapLibre GL JS 6.x, used imperatively from Svelte 5 (no wrapper library).** Draw stops and buses as GeoJSON `circle`/`symbol` layers, not `Marker` DOM elements.

Fallback: **Leaflet** if WebGL turns out to be a problem on real target devices. The app-side code (WKT parse, GeoJSON features, bus refresh loop) carries over almost unchanged.

What decides it:

1. **Grayscale basemap is native.** `raster-saturation: -1` is a style paint property, applied on the GPU. Leaflet needs a CSS `filter: grayscale(1)` on the tile pane. Measured: both look right on desktop. The cost of a CSS filter while panning on a mid-range phone is **unverified**.
2. **Markers and route lines run on the GPU and keep up with gestures.** 300 stops plus 20 buses in one GeoJSON source is tiny for MapLibre. Updating buses every 20-60 s is one `setData` call. Leaflet with 300 DOM markers is workable (`preferCanvas` / `circleMarker` helps). Neither has been measured on a mid-range Android phone (**unverified**).
3. **Touch gestures and the bottom sheet.** MapLibre has continuous pinch zoom, optional rotate/pitch, and `map.setPadding()` so the camera centres above a bottom sheet. Leaflet core has no map rotation. Its padding exists only per call (`fitBounds` `paddingBottomRight`).
4. **WebGL2 worked on WebKitGTK on this machine, which is the hard case.** Measured: NVIDIA RTX 3060 Ti on Wayland, webkit2gtk-4.1 2.54.4. MapLibre 6.21 rendered NLSC tiles in grayscale with default settings, with `WEBKIT_DISABLE_DMABUF_RENDERER=1`, and with `WEBKIT_DISABLE_COMPOSITING_MODE=1`. Older WebKitGTK (2.40-2.42), NVIDIA on X11, and Ubuntu 20.04/22.04 AppImages have documented WebGL failures (see Pitfalls). That risk is real but limited to the desktop build, which is secondary.

The case for Leaflet: about 10x smaller, no WebGL dependency, it is what the ebus site uses, and its first paint is faster. A local app loads its bundle from disk, so bundle size matters less than in a web page. That is why MapLibre wins on balance.

## Comparison

| Criterion | Leaflet 1.9.4 (stable) / 2.0.0-beta.6 | MapLibre GL JS 6.21.0 |
|---|---|---|
| Latest version (npm, 2026-12-10) | 1.9.4 stable (May 2023); 2.0.0-beta.6 (2026-12-03) | 6.21.0; 5.x line still published (5.24.1) |
| JS size, min+gzip (measured: `gzip -9` of the dist files) | 1.9.4 `leaflet.js` 42.4 KB + css 3.5 KB; 2.0b6 42.7 KB full, "25.6 kB gzipped" tree-shaken map + tile layer (changelog claim) | `maplibre-gl.mjs` 302 KB + worker `maplibre-gl-worker.mjs` 150 KB (loaded separately) + css 10.2 KB, about 460 KB in total |
| First paint (measured, desktop WebKitGTK, tiles cached) | about 40 ms to tile `load`; script parse 6 ms | about 410 ms to `idle` (includes the 300 ms default `raster-fade-duration`); module import 35 ms |
| Rendering | DOM `<img>` tiles, SVG or Canvas vectors, DOM markers | WebGL2 (required since v6) |
| 300 stops + 20 buses | OK with `circleMarker` + `preferCanvas`; DOM `L.marker` heavier (unverified on device) | GeoJSON source + circle/symbol layers; trivial for the GPU (unverified on device); avoid 300 `Marker` DOM nodes |
| NLSC WMTS as XYZ `{z}/{y}/{x}` | `L.tileLayer(url, {maxNativeZoom:15, maxZoom:19})` | raster source `tiles:[url], tileSize:256, maxzoom:15` (overzooms beyond 15). Verified rendering |
| Grayscale | CSS `filter: grayscale(1)` on `.leaflet-tile-pane` | `raster-saturation: -1`. Verified |
| WKT LINESTRING (300-400 pts), splitting | parse to `[lat,lng]`, two `L.polyline`s | parse to GeoJSON LineString, two features in one source (or data-driven colour) |
| WebGL needed | No | Yes, WebGL2 only (v6). v5 still had a WebGL1 fallback |
| Touch: pinch / rotate | Pinch zoom (2.0 uses Pointer Events); no map rotation; marker rotation added in 2.0 | Pinch zoom + rotate + pitch, each switchable (`touchZoomRotate`, `touchPitch`, `dragRotate`) |
| Bottom sheet | per-call `fitBounds` padding | `map.setPadding()` / `padding` on camera calls |
| Svelte 5 | sveaflet 0.1.5, svelte-leafletjs 2.0.0 (last publish Nov 2024); or imperative | svelte-maplibre-gl 2.3.0 (peer `maplibre-gl <6.19.0`), svelte-maplibre 2.1.0 (dep `maplibre-gl ^6.7`); or imperative |

## Details per criterion

### 1. Bundle size and first paint
- Sizes come from the npm tarballs (`npm pack`), gzip -9 of each dist file. MapLibre 6 is ESM-only and loads its worker from a real URL (`new URL('./maplibre-gl-worker.mjs', import.meta.url)`), falling back to fetch → Blob. Source: maplibre-gl 6.21.0 `dist/maplibre-gl.mjs`; CHANGELOG 6.0.0, "Switch to an ESM-only distribution".
- Leaflet 2.0 beta's tree-shaken size is from its CHANGELOG, 2.0.0-beta.1 section ("a map with a tile layer is 25.6 kB gzipped, down from 38 kB").
- First-paint numbers were measured once in a throwaway WebKitGTK (python-gobject WebKit2 4.1) page served from localhost, on desktop hardware. Mid-range Android will be slower; the factor is **unverified**.

### 2. Smoothness
- MapLibre's own migration guide says: "For large datasets MapLibre is faster due to its usage of webgl technology" (https://github.com/maplibre/maplibre-gl-js/blob/main/docs/guides/leaflet-migration-guide.md).
- At 300 points neither library is near its limit. The real difference is gestures: MapLibre zooms continuously at fractional zoom levels. Leaflet animates with CSS transforms and snaps to `zoomSnap`. From general knowledge, not measured.
- MapLibre `Marker` is a DOM element repositioned on every camera move. Use layers for stops and buses. From the source design, not benchmarked.

### 3. NLSC raster tiles
- Verified: MapLibre 6.21 raster source with the given URL, `maxzoom:15` and `raster-saturation:-1` rendered Taoyuan in grayscale in WebKitGTK at zoom 13. Overzoom beyond 15 is the default MapLibre behaviour for raster sources with `maxzoom`. Display beyond z15 was not visually checked.
- Leaflet `tileLayer` with `maxNativeZoom` loaded the same tiles (tile `load` fired). Not visually checked.

### 4. Route polyline
- Either library: a ~10-line WKT → coordinate-array parse. Split at the stop index into two features: passed and remaining, or per-direction. No library-specific blocker. No measurement needed.

### 5. WebGL in WebKitGTK and Android WebView (pitfalls)
**Measured locally (2026-12-10):** Arch/CachyOS, NVIDIA GA104, Wayland, webkit2gtk-4.1 2.54.4.
- `webgl2=true`, `webgl1=true`; the renderer string is masked as "Apple GPU".
- MapLibre rendered with default env, with `WEBKIT_DISABLE_DMABUF_RENDERER=1`, and with `WEBKIT_DISABLE_COMPOSITING_MODE=1`.
- One machine only. X11 and older distros were not tested.

**Known issues (primary sources):**
- tauri-apps/tauri#6559 (open): "Cannot run WebGL renders… WebGL: Context lost". It started with webkit2gtk 2.40 (when WebGL2 was enabled), and downgrading to 2.38 fixed it. A comment says MapLibre is affected too. Later comments tie it to NVIDIA + X11; reports continue to Jan 2026. https://github.com/tauri-apps/tauri/issues/6559
- tauri-apps/tauri#9394 (open, docs): WebKitGTK problem list. It covers NVIDIA needing `nvidia_drm.modeset=1`, WebGL broken on X11 since WebGL2 (Wayland works), and DMABUF errors fixed by `WEBKIT_DISABLE_DMABUF_RENDERER=1`. It adds resize death fixed by `WEBKIT_DISABLE_COMPOSITING_MODE=1`, and that AppImages built on Ubuntu 22.04 behave worse. https://github.com/tauri-apps/tauri/issues/9394
- tauri-apps/tauri#7761 (open): window freezes after WebGL ops; `WEBKIT_DISABLE_COMPOSITING_MODE=1` works around it. https://github.com/tauri-apps/tauri/issues/7761
- tauri-apps/tauri#2866 (closed): WebGL2 unavailable on older system WebKit (macOS < 12, Ubuntu 20.04). https://github.com/tauri-apps/tauri/issues/2866
- tauri-apps/tauri#8498 (closed as a duplicate of #6559): "Could not create a WebGL context" on Ubuntu 23.10 desktop. https://github.com/tauri-apps/tauri/issues/8498
- tauri-apps/tauri#5761 and #3988 (closed): slow canvas, and slow work with many DOM elements in WebKitGTK compared with Chromium. Relevant to Leaflet's DOM markers too. https://github.com/tauri-apps/tauri/issues/5761, https://github.com/tauri-apps/tauri/issues/3988
- tauri-apps/tauri#15936 (open): blank window under Xvfb until `WEBKIT_DISABLE_COMPOSITING_MODE=1`. Matters for CI screenshots. https://github.com/tauri-apps/tauri/issues/15936
- maplibre/maplibre-gl-js#8602 (closed 2026-09-29): on WPE WebKit (and "possibly WebKitGTK") touch, `click` didn't fire because of `preventDefault` on `touchmove`; a fix was discussed. Check that taps on stops work on Linux touchscreens. https://github.com/maplibre/maplibre-gl-js/issues/8602
- maplibre/maplibre-gl-js#8195 (closed): Safari 26 "WebGL context lost" on construction. It turned out to be Safari's own GPU state; restarting fixed it. A WebKit-family symptom to recognise. https://github.com/maplibre/maplibre-gl-js/issues/8195
- maplibre/maplibre-gl-js#8157 (closed, won't fix): old Android WebView on Chromium 88 fails on 5.23+; the maintainers state "We don't have plans to support old browsers". Android System WebView updates through Play, so normal phones are fine. Devices with frozen WebViews (e.g. Huawei without GMS) are a risk. https://github.com/maplibre/maplibre-gl-js/issues/8157
- MapLibre v6 throws `GPUInitializationError` from the `Map` constructor when no WebGL2 context is available (CHANGELOG, #8066). That lets the app catch it and show a fallback.
- MapLibre 6.0.0 CHANGELOG: "WebGL (v1) support has been removed; WebGL2 is now required."
- Android WebView WebGL2 support on mid-range devices: generally available in modern Chromium, but per-GPU blocklisting exists. Device-level numbers are **unverified**.

### 6. Svelte 5 integration
- svelte-maplibre-gl (MIERUNE) 2.3.0: 338 stars, pushed 2026-12-09. Peer dep `maplibre-gl "^5.19.0 || >=6.0.0 <6.19.0"`, so it lags the latest MapLibre (6.21).
- svelte-maplibre (dimfeld) 2.1.0: 523 stars, pushed 2026-11-28. Hard dependency `maplibre-gl ^6.7.0`, plus optional deck.gl peers.
- Leaflet: sveaflet 0.1.5 (Jul 2026, peer leaflet ^1.9.4) and svelte-leafletjs 2.0.0 (last publish Nov 2024). Neither targets Leaflet 2.
- The app needs one map, one raster source, two or three GeoJSON layers and one refresh loop. Plain `onMount` / `$effect` + `map.getSource(id).setData(...)` is about 30 lines and avoids version-pin lag. That matches the project rule "No layer over a known thing".

### 7. Gestures and bottom sheet
- MapLibre: `touchZoomRotate`, `touchPitch` and `dragRotate` options (src/ui/map.ts). Disable rotate/pitch for a bus app if wanted (`touchPitch:false`, `map.touchZoomRotate.disableRotation()`). `setPadding` keeps the focus point above the sheet. `cooperativeGestures` exists but is not wanted in a full-screen map.
- Leaflet 2.0 moved to Pointer Events. Its beta.6 fixed "pinch zoom on iOS firing a click". It has no map rotation in core.
- Bottom sheet over the map works the same in both: an absolutely positioned element above the map container. The sheet must keep its own touch events from reaching the map (`touch-action`, stopPropagation). General web knowledge, not library-specific.

## Cut / not done
- No Android device measurement (none attached; scope said no scaffolding). Smoothness on a mid-range phone stays **unverified**. A one-screen spike on a real phone should confirm it before committing.
- OpenLayers 10.11.0 seen (npm) but not evaluated in depth. It is not clearly better than either option for this scope.
- Leaflet 2.0 is beta only; it is not recommended to build on yet.
- Temp measurement dir deleted after the run.
