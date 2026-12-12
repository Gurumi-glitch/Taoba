# reqwest + cookie store in a Tauri 2 Android build (issue #3)

Researched 2026-12-10. Versions: tauri v2.13.0 (2026-11-28), reqwest v0.13.5 (2026-09-08),
reqwest v0.12.28 (2025-12-23, last 0.12), tauri-plugin-http 2.10.0 (v2 branch),
rustls-platform-verifier v0.7.1, webpki-root-certs 1.0.12.

## Answer

Yes, with one catch. `reqwest` 0.13 with `cookies` works, but its default rustls path uses
`rustls-platform-verifier`. On Android that verifier needs JNI setup and a Kotlin component
before it can be used. If that setup is missing, the first HTTPS request panics. The fix is to
give the client a fixed root list with `tls_certs_only(...)`. The verifier is then never
called, and the same code runs on Linux and Android.

Recommendation:

```toml
reqwest = { version = "0.13.5", default-features = false, features = ["rustls", "cookies", "json"] }
webpki-root-certs = "1"
```

```rust
let roots = webpki_root_certs::TLS_SERVER_ROOT_CERTS.iter()
    .map(|c| reqwest::Certificate::from_der(c.as_ref()))
    .collect::<reqwest::Result<Vec<_>>>()?;
let client = reqwest::Client::builder()
    .tls_certs_only(roots)      // bypasses rustls-platform-verifier on every OS
    .cookie_store(true)
    .build()?;
```

Don't use `tauri-plugin-http`. It adds nothing on the Rust side and exposes `fetch` to JS,
which this project does not want (see below).

## Evidence

### reqwest 0.13 TLS features (primary: Cargo.toml / CHANGELOG at tag v0.13.5)

- `default-tls = ["rustls"]` and `rustls = ["__rustls-aws-lc-rs", "dep:rustls-platform-verifier", "__rustls"]`.
  Every rustls feature pulls in the platform verifier, and no feature turns it off.
  The webpki-roots features were removed in 0.13.
  https://github.com/seanmonstar/reqwest/blob/v0.13.5/Cargo.toml
- From the CHANGELOG for 0.13.0: "rustls roots features removed, `rustls-platform-verifier` is used by default. To use
  different roots, call `tls_certs_only(your_roots)`." And for 0.13.1: "Fixes compiling with rustls on Android targets."
  https://github.com/seanmonstar/reqwest/blob/v0.13.5/CHANGELOG.md
- In `src/async_impl/client.rs` (v0.13.5, around lines 750-807), `rustls_platform_verifier::Verifier::new` is
  called only when `!config.tls_certs_only`. With `tls_certs_only`, the client uses
  `with_root_certificates(...)` (plain webpki) instead. Extra roots on top of the platform verifier are a
  hard error on Android ("rustls-platform-verifier could not load extra certs"), so
  `tls_certs_merge`/`add_root_certificate` is not a workaround there.
- The crypto provider defaults to aws-lc-rs (`__rustls-aws-lc-rs`). `rustls-no-provider` exists if you want ring.

### Known issues

| Link | What |
|---|---|
| https://github.com/seanmonstar/reqwest/issues/2966 (open) | "Android: Expect rustls-platform-verifier to be initialized". The reporter's **Tauri Android** app broke going from 0.12 to 0.13 with a panic at `rustls-platform-verifier/src/android.rs:94`. The reporter went back to 0.12 with `rustls-tls`. Workarounds in the thread: `tls_certs_only(rustls_native_certs::load_native_certs())` **returns an empty list on Android** (sak96, 2026-09-28). `tls_certs_only(webpki_root_certs::TLS_SERVER_ROOT_CERTS)` works (onehumandev, 2026-09-30). |
| https://github.com/seanmonstar/reqwest/issues/2968 (open) | Asks for a webpki-roots feature. seanmonstar does not want the 0.12 spread of root features back and suggested a possible `rustls-no-provider-no-roots`, which has not been added. ctz: Android has no NDK API for certificate verification, so JNI setup is unavoidable for the platform verifier. |
| https://github.com/seanmonstar/reqwest/issues/2948 (open) | Asks for a feature to drop rustls-platform-verifier. The answer was no, so the `jni` crate etc. stay in the dependency tree even when unused. |
| https://github.com/seanmonstar/reqwest/issues/3070 (open) | Native TLS on Android. Ruffle found that native roots "silently don't work" on Android and moved back to rustls with bundled roots. They also didn't want to ship OpenSSL. |
| https://github.com/tauri-apps/tauri/issues/13416 (closed) | A dependency that enables reqwest `native-tls` forces OpenSSL into the Android build, because Cargo features are additive. Tauri maintainer: "nothing we can do". Check `cargo tree -i openssl-sys` after adding crates. |
| https://github.com/tauri-apps/tauri/issues/13267 (closed) | How to init rustls-platform-verifier in Tauri Android: `webview.jni_handle().exec(...)` plus `init_with_refs(...)`. This is the path if the platform verifier is ever wanted. |
| https://github.com/aws/aws-lc-rs/issues/969 (open) | aws-lc-rs and Android 16 KB page-size support, which Google Play requires. Unresolved in the issue. **Unverified** whether it affects a Rust-linked static aws-lc build in a Tauri `.so`. Fallback: `rustls-no-provider` + `rustls` with `ring`. |
| aws-lc-rs Android cross-compile issues #918, #811, #819, #665 (all closed) | Past NDK/cmake trouble. The current requirements page says non-FIPS `aws-lc-sys` needs only a C compiler, with no CMake or bindgen: https://github.com/aws/aws-lc-rs/blob/main/book/src/requirements/README.md |

### What the platform-verifier route would cost (rustls-platform-verifier README, Android section)

- Gradle: add a Maven repo (`github.com/rustls/rustls-platform-verifier/raw/maven-archive/...`) and a
  dependency whose version must match `Cargo.lock`. It needs a `cargo metadata` call in Gradle.
- A Proguard keep rule: `-keep, includedescriptorclasses class org.rustls.platformverifier.** { *; }`.
- A Rust call to `init_with_env` / `init_with_refs` before any networking.
- https://github.com/rustls/rustls-platform-verifier#android
- The Tauri app would have to edit its generated `gen/android` Gradle files. Not worth it for one known host.

### Native-tls / OpenSSL

Not recommended. reqwest #3070 and tauri #13416 show it means cross-compiling or vendoring OpenSSL
for each Android ABI. The ebus host does not need it.

### tauri-plugin-http (v2 branch, 2.10.0)

- It depends on `reqwest = "0.12.16"`. Its default features are `rustls-tls` (= reqwest 0.12 `rustls-tls-webpki-roots`
  with ring) and `cookies`. https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/http/Cargo.toml
- On the Rust side it only does `pub use reqwest;` (src/lib.rs). The cookie jar (`.cookies` file in the app cache dir,
  only persistent cookies saved) is wired only into the JS `fetch` commands (`commands.rs` around line 479). Tauri
  docs: "In Rust you can utilize the `reqwest` crate re-exported by the plugin."
  https://v2.tauri.app/plugin/http-client/
- The move to reqwest 0.13 was merged to the **v3** branch only, because the re-export makes it breaking (PR #3593, 2026-10-09).
  Under v3 the plugin will hit the same Android platform-verifier issue (**unverified**: no v3 Android report found).
- Verdict: it gives nothing for a Rust-only client and registers JS `fetch` commands that this project bans.
  Use reqwest directly.

### Alternative: stay on reqwest 0.12.28

`reqwest = { version = "0.12.28", default-features = false, features = ["rustls-tls", "cookies", "json"] }`
uses webpki-roots with ring, with no Android setup. That is the config the #2966 reporter runs in Tauri Android. Downsides:
0.12 has had no releases since 2025-12-23, and the planned v3 Tauri plugins use 0.13. Prefer 0.13 + `tls_certs_only`.

## Site-specific checks

- The ebus cert chain ends at TWCA roots ("TWCA CYBER Root CA" and "TWCA Global Root CA"). Both are in
  webpki-root-certs `src/lib.rs` (checked 2026-12-10, via `openssl s_client` and a grep of the crate source).
- **Linux desktop smoke test (verified):** reqwest =0.13.5 `["rustls","cookies","json"]` + `tls_certs_only(webpki_root_certs)`
  + a cookie `Jar`. A GET to `https://ebus.tycg.gov.tw/ibusWeb/` returned 200 over HTTP/1.1, and the jar held `csrftoken`.
  Secure/HttpOnly/SameSite=Lax do not block a non-browser jar.
- **Android: not built or run** (no NDK or android target on this machine). The Android claim rests on
  reqwest #2966's webpki-root-certs workaround report and on the reqwest source path above.
- Response headers (`Vary: Cookie, Accept-Language`, `Max-Age=31449600` = Django's default `CSRF_COOKIE_AGE`,
  `Referrer-Policy: same-origin`) suggest Django. **Inferred, not confirmed.** If it is Django, the CSRF middleware on
  HTTPS checks `Origin` if present, otherwise **rejects a POST with no `Referer`** ("Referer checking failed - no Referer").
  https://github.com/django/django/blob/main/django/middleware/csrf.py (`process_view`, `_check_referer`).
  reqwest's `referer(true)` default only sets Referer on redirects (**unverified** detail). So the client should
  send `Referer: https://ebus.tycg.gov.tw/ibusWeb/` (or a matching `Origin`) explicitly with each POST.

## Pitfalls checklist

1. A default reqwest 0.13 client on Android panics with "Expect rustls-platform-verifier to be initialized". Always use `tls_certs_only`.
2. `rustls-native-certs` returns no roots on Android. Use `webpki-root-certs` instead.
3. `tls_certs_merge`/`add_root_certificate` without `tls_certs_only` gives an error on Android.
4. Any dependency that enables reqwest `native-tls` pulls OpenSSL into the Android build. Audit with `cargo tree -i openssl-sys`.
5. aws-lc-rs and the Google Play 16 KB page requirement are open (aws-lc-rs #969). If it bites, use `rustls-no-provider` + ring.
6. Bundled roots go stale. Bump `webpki-root-certs` from time to time.
7. Django-style CSRF on HTTPS needs `Referer`/`Origin` on POST (inferred backend).
