# Phase 8 security and privacy review

## 1. Threat model

The journal is a single-user, local-first Windows desktop application. The security boundary
is the operating-system user account. The review assumes:

- the local user and processes running as that user are trusted;
- renderer content, imported backups, MT5 outbox files, and manually entered notes are
  untrusted input;
- the application must not open a network listener, route orders, or store broker
  credentials;
- a future MT5/RiskPilot emitter writes read-only JSONL to a user-selected local folder.

Out of scope: remote multi-user access, server deployment, OS-level malware, physical access,
and NinjaTrader/Rithmic connectors.

## 2. Findings and remediation

| ID   | Severity | Finding                                                                      | Remediation                                                                                                      | Status |
| ---- | -------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------ |
| S-01 | High     | IPC handlers accepted calls without checking the sender frame.               | Added `assertTrustedIpcSender` and `secureHandle`; every handler now uses it.                                    | Fixed  |
| S-02 | High     | Packaged app could be pointed at a dev server through `VITE_DEV_SERVER_URL`. | The env override is ignored when `app.isPackaged` for window load, CSP, and IPC trust.                           | Fixed  |
| S-03 | High     | Renderer lacked an enforced CSP and could open windows or attach webviews.   | Added CSP meta/header, denied window opens and navigation, set `webviewTag:false`, and guarded all web contents. | Fixed  |
| S-04 | High     | Renderer permissions and Node integration were broader than needed.          | `sandbox:true`, `contextIsolation:true`, `nodeIntegration:false`, all permission requests denied.                | Fixed  |
| S-05 | Medium   | Database, WAL, evidence, and backup files inherited the process umask.       | Main process sets `umask(0o077)`; data root `0700`; DB and evidence files `0600`.                                | Fixed  |
| S-06 | Medium   | Credential-like free text could be exported in JSON, CSV, or backup.         | Added `findSensitiveText` and blocked exports/backups with `EXPORT_SECRET_DETECTED`.                             | Fixed  |
| S-07 | Medium   | Startup, restore, and integration errors were logged unredacted.             | All main-process error messages pass through `redactText`.                                                       | Fixed  |
| S-08 | Medium   | Deleted SQLite rows could remain in free pages.                              | `secure_delete = ON`.                                                                                            | Fixed  |
| S-09 | Low      | `frame-ancestors` in a meta CSP is ignored and produced a console warning.   | Removed it from the meta tag; the response-header CSP keeps `frame-ancestors 'none'`.                            | Fixed  |
| S-10 | Low      | No automated guard against re-introducing direct `ipcMain.handle`.           | Static test fails if a handler bypasses `secureHandle`.                                                          | Fixed  |
| S-11 | Low      | No automated guard against network listeners or dynamic code.                | Static test rejects `createServer`, `.listen`, `child_process`, `eval`, `new Function`, `openExternal`.          | Fixed  |

## 3. Controls verified in this phase

- **IPC**: only the packaged `dist/index.html` file or the unpackaged Vite dev origin is
  trusted. Subframes, remote origins, `javascript:`, `data:`, credentialed URLs, and
  malformed URLs are rejected.
- **Renderer shell**: sandboxed, context-isolated, no Node integration, no webview tag,
  no drag-and-drop navigation, no DevTools in packaged builds, no permission grants.
- **Content Security Policy**: `default-src 'self'`, `script-src 'self'` in packaged
  builds, no objects, no base-uri, no forms, no workers, no media. The unpackaged Vite dev
  server adds `'unsafe-inline'` for React Fast Refresh; packaged builds never do.
  Dev-server connections are allowed only when the app is unpackaged.
- **Filesystem**: data root `0700`; SQLite database, WAL, evidence, logs, and exports `0600`;
  atomic temporary files; path traversal checks for backup archives and evidence paths.
- **Secrets**: no broker password, API token, or credential field is stored by the journal.
  Integration payloads with credential-like keys or values are rejected. Exports and
  backups are blocked if a credential-like field or free-text value is found.
- **Logs**: integration logs use `0600` and redact URLs and credential-like values.
- **Network**: no HTTP/TCP listener, no outbound HTTP client, no child-process execution.
  The app remains usable offline.

## 4. Residual risk

| Risk                                                                  | Impact                                                           | Owner action                                                         |
| --------------------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------- |
| Windows ACLs are not POSIX modes; protection depends on profile ACLs. | Another user on the same machine may read data if ACLs are weak. | Verify `%LOCALAPPDATA%` ACLs on the target Windows image.            |
| `style-src 'unsafe-inline'` is required by current inline styling.    | A script injection could add inline styles.                      | Keep `script-src 'self'`; remove inline styles in a future phase.    |
| No encryption at rest.                                                | Local account compromise exposes the journal.                    | Use OS full-disk encryption; add optional DB encryption later.       |
| No code signing.                                                      | Windows SmartScreen warning and tamper risk.                     | Sign the installer before distribution.                              |
| User-controlled MT5 outbox folder.                                    | A same-user process can write events.                            | Keep explicit mappings and schema validation; do not trust payloads. |
| Backups and exports are readable by the user who created them.        | User may copy them to an unsafe location.                        | Store backups on encrypted media; document handling.                 |
| Dev server mode trusts a loopback origin and allows inline scripts.   | Only unpackaged development builds.                              | Do not ship a dev build; keep `app.isPackaged` guard.                |

## 5. Release position

No open high-severity defect remains in the reviewed code. The Windows NSIS installer was
cross-built and structurally inspected, but Windows install/first-launch and Windows ACL
behavior remain release gates because they cannot be verified in this Linux workspace. The
release must not be labelled production-ready for Windows until those gates are run on the
target environment.
