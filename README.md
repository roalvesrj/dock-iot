# Dock IoT

**A local-first desk dock for the devices on your network.** Cameras first; sensors, lights, climate and network in one compact floating bar. The cloud is used only to authenticate and sync Tuya — everything else runs locally.

[Português (BR)](README.pt-BR.md) · [Architecture](docs/ARCHITECTURE.md) · [Integrations](docs/INTEGRATIONS.md) · [Release process](docs/RELEASE.md) · [Name options](NAME_OPTIONS.md)

![Dock IoT with cameras open](docs/screenshots/hero.png)

## Why Dock IoT

- **Always at hand.** A frameless 58 px floating dock, auto-sized to its content, with colored category tiles and no scrollbars.
- **One window per device.** Each camera or sensor opens in its own resizable window, with persisted position and size, maximize/restore, fullscreen and a pinned mode that keeps the whole frame visible.
- **IP cameras done locally.** Demo, MJPEG and RTSP/ONVIF streams; RTSP is converted to WebRTC by a local `go2rtc` process bound to `127.0.0.1`.
- **Events without the cloud.** Dahua/Intelbras HTTP events, ONVIF PullPoint and local motion detection, with an animated frame, dock pulse, sound and OS notification.
- **Tuya local control.** QR authorization, on-demand catalog/key sync, then local TCP control (protocols 3.1–3.5), including Zigbee children behind a hub.
- **Media and network.** Roku discovery and full remote control; status for Samsung, LG, Android TV and Apple TV. Starlink read-only telemetry over local gRPC-Web.
- **HTTP/JSON integrations.** Add read-only API cards to any dock category, with JSON Pointer mapping and no executable scripting.
- **Secure by default.** Secrets stay in the main process, IPC is typed and validated with zod, and the renderer never receives passwords (MJPEG is the documented exception).
- **Cross-platform and updatable.** Windows, Linux and macOS builds; GitHub-based updates that verify SHA-256 before applying.

## Install

Prebuilt packages are published on the [Releases](https://github.com/roalvesrj/dock-iot/releases) page:

| Platform | Artifact |
| --- | --- |
| Windows x64 / arm64 | `DockIoT-<version>-x64-setup.exe` / `DockIoT-<version>-arm64-setup.exe` |
| Linux x64 | `DockIoT-<version>-amd64.deb` / `DockIoT-<version>-x86_64.AppImage` |
| macOS | build from source (signing and notarization are not configured) |

Every release includes `SHA256SUMS.txt`. Installers are currently **not code-signed**; Windows SmartScreen may warn.

### Updating

Dock IoT checks the latest GitHub release on startup and every 6 hours, then shows an update pill in the dock. Nothing is downloaded or installed until you open the update dialog and confirm.

- **Windows / `.deb`**: the verified installer is opened for you to finish.
- **AppImage**: the running file is replaced in place (atomic `rename` + `fsync`) and the app relaunches after the current process exits.

> AppImage users coming from **0.8.0** should replace the AppImage manually once with the 0.8.1+ file; the in-place updater applies from 0.8.1 onward.

## Run from source

### Requirements

- **Node.js 22.13+** (validated with Node 24 and Electron 45)
- **npm 10+**
- Windows 10+, macOS 12+, or a Linux desktop with X11/Wayland and tray support
- Optional: `ffmpeg` on `PATH` for audio/H.264 transcoding (passthrough H.264 does not need it)
- Linux from Windows: WSL 2 with Node and WSLg for GUI verification

### Development

```bash
npm install
npm run dev
```

If npm blocks Electron's install script, run `node node_modules/electron/install.js`.

The app opens the dock and seeds **7 demo devices** (3 cameras + sensor + light + climate + network). Remove them in **Settings → Devices → Remove demo** or **Preferences → Data**.

### Video engine (go2rtc)

RTSP cameras need [go2rtc](https://github.com/AlexxIT/go2rtc). Either install it from **Settings → Preferences → Video engine → Install engine**, or bundle it before building:

```bash
npm run go2rtc:fetch
```

The app looks for the binary in this order: `DOCKIOT_GO2RTC_PATH` → manual path in Preferences → `userData/bin` → `resources/bin` → system `PATH`. The engine listens only on `127.0.0.1`.

## Configuration

Detailed guides live in [`docs/`](docs/).

- **Cameras** — add RTSP/ONVIF or MJPEG manually, or discover ONVIF cameras with WS-Discovery. Shared UniFi Protect links (`enableSrtp`) are normalized locally; H.265 can be forced to H.264 transcoding.
- **Tuya** — authorize with the Tuya/Smart Life User Code + QR, then sync. Local keys stay encrypted in the OS keyring when available.
- **HTTP/JSON APIs** — configure endpoint, auth, JSON Pointer mapping and the dock category where the card appears.
- **Media** — Roku (full ECP remote + apps) and discovery/status for other TV brands.
- **Starlink** — read-only status, throughput, latency, obstruction and alerts from the local dish.
- **Discovery** — runs WS-Discovery, SSDP/mDNS and UDP probes in parallel.

## Updates and releases

The `main` branch is the released state. Pushing to `main` runs the release workflow, which builds Windows x64/arm64, AppImage and DEB, writes `SHA256SUMS.txt` and publishes `v<version>` with notes from [`CHANGELOG.md`](CHANGELOG.md). See [`docs/RELEASE.md`](docs/RELEASE.md) for the full gate.

## Architecture

```text
main process
  SQLite (node:sqlite) · device monitor · go2rtc · ONVIF discovery
  camera events · Tuya local/cloud · Starlink · HTTP integrations
  window manager (dock + N device windows + settings)
        │ typed IPC (zod validated)
   preload (contextBridge)
        │
  dock renderer · device renderer · settings renderer
  Vue 3 + Vuetify 3 + Lucide
```

`nodeIntegration` is off, `contextIsolation` and `sandbox` are on, navigation and `window.open` are blocked, and external links go through `shell.openExternal` with `http(s)` validation. Details in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Project layout

```text
src/
  main/        Electron main process (db, ipc, services, windows, runtime)
  preload/     typed contextBridge API
  renderer/    Vue 3 UI (dock, device, settings) + i18n
  shared/      types, IPC contracts, constants
scripts/       E2E checks, screenshots, Linux/WSL pipeline
docs/          architecture, integrations, release, reviews
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | electron-vite development |
| `npm run build` | typecheck + production build in `out/` |
| `npm start` | run the production build |
| `npm test` | Vitest unit tests |
| `npm run check` | format + lint + typecheck + tests |
| `npm run verify:a11y` | axe-core against real windows |
| `npm run verify:windows` | dock, window sizes, maximize/fullscreen, pin |
| `npm run verify:events` | camera events, dock pulse, sound and notifications |
| `npm run verify:stream` | synthetic RTSP → go2rtc → WebRTC |
| `npm run verify:update` | update pill, modal, notes and accessibility |
| `npm run verify:packaged` | smoke test of the packaged app |
| `npm run dist:win` | Windows NSIS x64/arm64 installers |
| `npm run dist:linux:wsl` | AppImage + DEB via WSL |
| `npm run dist:mac` | DMG/ZIP (signing not configured) |
| `npm run test:linux` / `verify:linux` | Linux tests and GUI checks in WSL |

`verify:*` scripts expect a production build (`npm run build`), use a temporary `userData` and never touch your real database.

## Quality

- `npm run check` is the commit gate: Prettier, ESLint (`--max-warnings=0`), `tsc`/`vue-tsc` and Vitest.
- CI runs on **all branches** (Ubuntu + Windows), including audit, accessibility and window regressions.
- The update path is fail-closed: HTTPS + GitHub hosts, size limit, mandatory `SHA256SUMS.txt` and SHA-256 verified before applying.

## Security

Secrets never reach the renderer except for the documented MJPEG URL. `safeStorage` failures are fail-closed. IPC handlers declare an allowed window role and validate input at the boundary. See [`SECURITY.md`](SECURITY.md).

## Known limitations

- No recording, PTZ or two-way audio yet.
- Roku has full remote control; other TV brands are identified/status-only.
- Tuya cameras are not played through the local channel.
- API integrations are read-only (GET + JSON), without OAuth2 or pagination.
- Code signing/notarization is not configured in this repository.
- Wayland may restrict global shortcuts and tray behavior depending on the compositor.

## Naming

The product is **Dock IoT** (repository and code identifier: `dockiot`). Alternative names, rationale and a brand checklist are kept in the open [`NAME_OPTIONS.md`](NAME_OPTIONS.md) file so anyone can contribute.

## License

MIT. See [`LICENSE`](LICENSE) and [`docs/THIRD_PARTY.md`](docs/THIRD_PARTY.md).
