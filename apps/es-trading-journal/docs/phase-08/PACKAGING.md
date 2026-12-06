# Packaging, installation, and data retention

## 1. Build on Windows x64

The approved release target is Windows x64. Run on a Windows build host or Windows CI
runner:

```powershell
cd apps\es-trading-journal
npm ci
npm run rebuild:native
npm run dist
```

`npm run dist` runs `npm run build` and then `electron-builder`. The NSIS installer is
written under:

```text
apps\es-trading-journal\release\
```

Expected artifact names include `ES Trading Journal Setup 0.1.0.exe` and the unpacked
application directory. The exact name depends on the Electron Builder version.

### Cross-building the Windows installer on Linux

The Phase 8 workspace is Linux x64. `better-sqlite3` 13.2 ships Node-API prebuilds for
`win32-x64` inside the npm package. Because Node-API is ABI-stable across Electron versions,
the Windows prebuild can be packaged without running `node-gyp` for Windows. The earlier
attempt failed only because Electron Builder tried to rebuild the module from source.

Verified cross-build command (requires `wine`, `wine32:i386`, and an initialized Wine
prefix; `xvfb` is not needed for the NSIS target):

```bash
sudo dpkg --add-architecture i386
sudo apt-get update
sudo apt-get install -y --no-install-recommends wine wine64 wine32:i386
export WINEPREFIX=$HOME/.eswine WINEARCH=win64
wineboot -u

cd apps/es-trading-journal
npm run build
npx electron-builder --win nsis --x64 --publish never \
  -c.npmRebuild=false \
  -c.directories.output=release-win \
  -c.publish.provider=generic \
  -c.publish.url=https://example.invalid/es-journal/
```

`wine32:i386` is required because Electron Builder runs the 32-bit `rcedit` under Wine to
stamp the installer's version resources. Without it the build fails with
`wine: failed to load ... ntdll.dll` or `spawn wine ENOENT`.

`-c.npmRebuild=false` is safe here because the package contains
`app.asar.unpacked/node_modules/better-sqlite3/prebuilds/win32-x64.node`, a Node-API
binary. Do not use this flag with a native module that lacks a Windows prebuild.

The `publish.provider`/`publish.url` values only satisfy Electron Builder's update-info
step. They are not embedded in the application and the app has no updater or network
client. The generated `latest.yml` is a sidecar file, not part of the installer.

The build produced:

| Artifact                             | Size          | SHA-256                                                            |
| ------------------------------------ | ------------- | ------------------------------------------------------------------ |
| `ES Trading Journal Setup 0.1.0.exe` | 134,498,950 B | `877fa43000c4a6f85c377ce2d3886dd86b74b3e26fa5035e8d74dac1e51dbbf6` |

The NSIS target is not byte-reproducible: it embeds build timestamps and a block map. Each
rebuild of the same source yields a different SHA-256. The hash above identifies one
artifact only; record the hash of the exact file you release.

This artifact was built and structurally inspected in the Linux workspace. It was not
launched on Windows; every Windows install/launch/update/uninstall and ACL check remains an
owner gate. The recommended release build is still `npm run dist` on Windows x64.

## 2. What was verified in this workspace

| Step                                                          | Result                                              |
| ------------------------------------------------------------- | --------------------------------------------------- |
| `npm run build`                                               | Pass                                                |
| `npx electron-builder --linux dir --publish never`            | Pass; `release/linux-unpacked`                      |
| Launch `release/linux-unpacked/es-trading-journal` under Xvfb | Pass; process stayed alive and created the database |
| Data root permissions                                         | `0700`                                              |
| Database and WAL permissions                                  | `0600`                                              |
| Windows NSIS cross-build                                      | Pass; 134,498,950 B installer, PE header verified   |
| Windows installer launch/install on Windows                   | Not verified; requires a Windows host               |

The Linux package is a development verification artifact. The Windows installer is the
owner's release target, but its Windows launch is not claimed as verified. Build artifacts
are not committed to Git (`release/` and `release-win*/` are ignored).

### Packaged launch smoke test

```bash
cd apps/es-trading-journal
rm -rf /tmp/es-journal-smoke && mkdir -p /tmp/es-journal-smoke
timeout 25 xvfb-run -a env HOME=/tmp/es-journal-smoke \
  ./release/linux-unpacked/es-trading-journal --no-sandbox --disable-gpu
```

The process is expected to keep running until the timeout (`exit 124`). Verify:

```bash
stat -c '%a %n' \
  /tmp/es-journal-smoke/.config/es-trading-journal/ES-Trading-Journal \
  /tmp/es-journal-smoke/.config/es-trading-journal/ES-Trading-Journal/journal.db
```

Expected: `700` for the data directory and `600` for `journal.db`.

## 3. Installation

- Windows 10 or Windows 11, x64.
- The NSIS installer is per-user by default and allows choosing the installation directory.
- No administrator rights are required for a per-user install.
- The app does not install a Windows service, driver, or network listener.
- The app does not require Node.js, Python, MT5, or an internet connection at runtime.

## 4. Update

1. Create a backup in **Data Management**.
2. Close the running app.
3. Run the new installer over the existing installation.
4. Start the app. Additive database migrations run automatically.
5. Check **Settings & Data → Versions** for the app and schema versions.
6. Run a smoke check: open a trade, open analytics, and restore a test backup.

Downgrades are not supported after a schema migration. Restore the pre-upgrade backup with
the matching or newer app instead.

## 5. Uninstall and data retention

- `deleteAppDataOnUninstall` is `false` in `package.json`.
- Uninstalling removes the application binaries but keeps the user data root.
- Default data root on Windows: `%LOCALAPPDATA%\ES-Trading-Journal`.
- Backups live under `<data root>\backups`.
- To remove all journal data, uninstall and then delete `%LOCALAPPDATA%\ES-Trading-Journal`
  manually. This is irreversible; create a backup first.
- The uninstaller does not delete files outside the data root.

## 6. Offline behavior

- The renderer loads local files from `dist/index.html` in packaged builds.
- Fonts are bundled from `@fontsource/vazirmatn`.
- There is no HTTP client, telemetry, account service, or remote API.
- MT5 integration reads local files only and has no socket listener.
- A missing MT5 terminal or outbox does not block manual journaling.

## 7. Code signing and distribution

- No code-signing certificate is configured in this repository.
- Unsigned installers may trigger Windows SmartScreen.
- Sign the installer with the owner's certificate before distribution.
- Publish the SHA-256 of the installer alongside the release.
- Do not publish a build produced with a mismatched native module.

## 8. Release checklist for the Windows host

`[x]` = run and observed in the Linux workspace during Phase 8. `[ ]` = not executed; requires
a Windows x64 host. The detailed owner procedure is in `WINDOWS_ACCEPTANCE.md`.

- [x] `npm ci` and all quality gates (Linux workspace).
- [x] `npm run typecheck`.
- [x] `npm run lint`.
- [x] `npm run format:check`.
- [x] `npm test` — 30 files, 271 tests.
- [x] `npm run test:perf` — pass on re-run.
- [x] `npm run test:ui-release` — 36 checks, 0 failures.
- [x] `npm run build`.
- [x] Windows NSIS cross-build; SHA-256 recorded in §1.
- [ ] GitHub Actions / CI verification. None exists for this branch; see `RELEASE_GATE.md` §2.
- [ ] `npm run dist` on Windows x64 (recommended release build).
- [ ] Install the NSIS package on a clean Windows user profile.
- [ ] Verify first launch, language switch, theme switch, and OS theme change.
- [ ] Verify create/edit/archive/restore trade, partial fills, review, evidence, analytics.
- [ ] Verify backup, restore, and a schema 4 backup upgrade.
- [ ] Verify uninstall keeps data and manual deletion removes it.
- [ ] Verify the app launches with the network adapter disabled.
- [ ] Verify Windows data-directory and database ACL behavior.
- [ ] Recompute and attach the installer SHA-256 and QA evidence to the release.
