<div align="center">

<img src="docs/images/banner.png" alt="drift — a desktop client for Navidrome" width="100%">

<br>

[![Latest release](https://img.shields.io/github/v/release/wickedlovesunturned/drift?style=for-the-badge&color=ff5470&labelColor=18181a)](https://github.com/wickedlovesunturned/drift/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/wickedlovesunturned/drift/total?style=for-the-badge&color=7a7cff&labelColor=18181a)](https://github.com/wickedlovesunturned/drift/releases)
[![Built with Tauri 2](https://img.shields.io/badge/Tauri-2-4fd6ff?style=for-the-badge&labelColor=18181a&logo=tauri&logoColor=white)](https://tauri.app/)
[![License: MIT](https://img.shields.io/badge/license-MIT-d4d4d8?style=for-the-badge&labelColor=18181a)](LICENSE)

**[Download for Windows](https://github.com/wickedlovesunturned/drift/releases/latest)** &nbsp;·&nbsp; [Features](#features) &nbsp;·&nbsp; [Build from source](#build-from-source) &nbsp;·&nbsp; [Shortcuts](#keyboard-shortcuts)

</div>

---

**drift** is a desktop music player for your own [Navidrome](https://www.navidrome.org/) (or any
Subsonic-compatible) server. It looks and feels like the big streaming apps, but plays *your* library.
Built with [Tauri 2](https://tauri.app/), React and TypeScript, so it is small, fast, and native on
Windows, macOS and Linux.

No server is baked in: on first launch you point drift at your own instance and sign in.

<img src="docs/images/screenshot-home.png" alt="drift home screen" width="100%">

## Features

<table>
<tr>
<td width="50%" valign="top">

### 🎧 Listening
- Home, Albums, Favorites, Playlists and artist pages, with search across the whole library
- Shuffle, repeat, seek, and a resizable **Playing Next** queue
- **Auto DJ** keeps the music going with similar tracks, the same genre, or random picks
- **Sleep timer**, a volume overlay, and Navidrome jukebox playback if your account allows it
- Picks up exactly where you left off: queue, position and last page survive a restart

</td>
<td width="50%" valign="top">

### ✨ Extras
- **Synced lyrics** (LRC) from Navidrome with an [LRCLIB](https://lrclib.net) fallback; click a line to seek
- **Themes**: dark, light, or your own multi-color gradient and accent
- **Discord Rich Presence** with album art and timestamps
- **Last.fm scrobbling** with now playing
- **drift Wrapped**, a yearly recap of what you played
- Media keys, Windows taskbar controls, and silent self-updates

</td>
</tr>
</table>

<img src="docs/images/screenshot-album.png" alt="Album page with the Playing Next queue open" width="100%">

### Lyrics that follow along

Press <kbd>Y</kbd> for the lyrics panel, and <kbd>Y</kbd> again for full screen. Synced lines
highlight as the song plays and you can click any line to jump there. If the timing is a little
off, nudge it with the **±0.5s** controls. drift checks your Navidrome server first, then
LRCLIB.

<img src="docs/images/screenshot-lyrics.png" alt="Synced lyrics panel" width="100%">

### Make it yours

Pick light or dark, then layer up to five gradient colors, an angle, an intensity and an accent
color under **Settings → Appearance**. The gradient glows through the whole window.

<img src="docs/images/themes.png" alt="Dark, light and custom gradient themes" width="100%">

<img src="docs/images/screenshot-playlist.png" alt="Playlist page with a warm custom theme" width="100%">

### drift Wrapped

Every December, drift turns your listening history into a story: top artists, top songs, how many
days you pressed play, your longest streak, and a share card at the end. It is built from your own
local play history, so nothing leaves your machine. Each year's Wrapped is out from December 1
through January 30, starting with 2027 (the first year drift has a full history for).

<img src="docs/images/wrapped.png" alt="drift Wrapped slides" width="100%">

## Install

Grab the latest **`drift_<version>_x64-setup.exe`** from
[Releases](https://github.com/wickedlovesunturned/drift/releases/latest) and run it. It installs per
user (no admin prompt) and sets up WebView2 for you if it is missing.

On first launch, enter your server URL (for example `https://music.example.com`), username and
password. That's it.

drift **updates itself**. When a new release is out, a prompt appears above the player bar; click
**Update**, then **Restart**. Your settings, server and queue all carry over.

> macOS and Linux builds are not published yet. You can [build them from source](#build-from-source).

## Keyboard shortcuts

| Keys | Action |
|------|--------|
| <kbd>Space</kbd> / <kbd>K</kbd> | Play / pause |
| <kbd>←</kbd> / <kbd>→</kbd> | Seek 5 seconds |
| <kbd>J</kbd> / <kbd>L</kbd> | Seek 10 seconds |
| <kbd>Ctrl</kbd> + <kbd>←</kbd> / <kbd>→</kbd>, or <kbd>P</kbd> / <kbd>N</kbd> | Previous / next track |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Volume by 5 |
| <kbd>M</kbd> | Mute |
| <kbd>S</kbd> | Shuffle |
| <kbd>R</kbd> | Repeat mode |
| <kbd>F</kbd> | Favorite current song |
| <kbd>Q</kbd> | Toggle Playing Next panel |
| <kbd>Y</kbd> | Toggle lyrics panel |

## Integrations

<details>
<summary><b>Discord Rich Presence</b></summary>

<br>

Presence is off until you enable it, and it needs your own Discord application so the art assets
belong to you.

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and create a
   **New Application** (or rename an existing one to **drift**; Discord shows that application
   name on your profile, and the client ID is what drift uses).
2. Copy the **Application ID** into Settings, under Discord Application Client ID.
3. Open **Rich Presence → Art Assets** and upload a square image named `app_logo` (or whatever you
   set as the fallback key).
4. Enable **Show what I am listening to on Discord** and keep Discord running.

When a track is playing, drift publishes:

| Field | Value |
|-------|-------|
| Details | Track title |
| State | `Artist - Album` |
| Large image | Public album art when Discord can fetch it, otherwise your fallback asset |
| Timestamps | Start and end derived from playback position and duration |
| Button | `Open drift`, linking to your configured server URL |

Presence clears on pause, on stop, and when the setting is turned off.

Discord fetches cover art from its own servers, so artwork only appears if your Navidrome URL is
reachable from the public internet over HTTPS. Otherwise drift falls back to your uploaded asset, or
to a Last.fm cover if you supply a [Last.fm API key](https://www.last.fm/api/account/create) in
Settings.

</details>

<details>
<summary><b>Last.fm scrobbling</b></summary>

<br>

1. Create an API account at [last.fm/api](https://www.last.fm/api/account/create).
2. Open **Settings → Last.fm** and paste your API key and shared secret.
3. Enter your Last.fm username and password, then click **Connect Last.fm**.
4. Turn on **Enable scrobbling**. Plays scrobble after half the track or four minutes, whichever is lower.

The same API key can also power Discord album art when Rich Presence is enabled.

</details>

## Where your data lives

| What | Where |
|------|-------|
| Server URL, username, Discord and Last.fm settings | `settings.json` in your OS config directory under `drift/` |
| Password | OS keyring (Windows Credential Manager, macOS Keychain, Secret Service on Linux) |
| Playback session and last view | `session.json` alongside `settings.json` |

On Windows that config directory is `%APPDATA%\drift`.

## Build from source

You will need:

- Node.js 20+
- Rust stable, via [rustup](https://rustup.rs/)
- **Windows:** Visual Studio Build Tools with "Desktop development with C++", plus WebView2
  (preinstalled on Windows 10/11)
- **macOS:** Xcode Command Line Tools
- **Linux:** the [Tauri system dependencies](https://tauri.app/start/prerequisites/) for your distro

```bash
git clone https://github.com/wickedlovesunturned/drift
cd drift
npm install
npm run tauri dev       # run in development
npm run tauri build     # production build
```

Installers and binaries land in `src-tauri/target/release/bundle/`.

<details>
<summary><b>Windows installer details</b></summary>

<br>

The primary Windows artifact is a branded NSIS installer (`drift_<version>_x64-setup.exe`). A plain
MSI is still produced by `npm run tauri build`, but the branding and install hooks below apply only
to the NSIS installer. Build just that target with:

```bash
npm run tauri build -- --bundles nsis
```

What the installer does beyond the Tauri defaults:

| Area | Behaviour |
|------|-----------|
| Branding | drift sidebar and header artwork, drift icon on setup and uninstaller |
| Install scope | Per-user, no UAC prompt (`installMode: currentUser`) so in-app updates are silent |
| License | MIT license page, sourced from `LICENSE` |
| WebView2 | Silently installs the runtime via the Microsoft bootstrapper if it is missing |
| Upgrades | Backs up `settings.json` and `session.json` to `.bak` before overwriting anything |
| Downgrades | Blocked, so a stale installer cannot clobber a newer install |
| Uninstall | Asks whether to also delete `%APPDATA%\drift`; your keyring password is never touched |
| Silent install | `drift_<version>_x64-setup.exe /S` — never prompts, and always keeps user data |
| Updates | Doubles as the update package — see [Updating](#updating) |

The pieces live in `src-tauri/installer/`:

```
header.bmp      150x57  header strip on the inner pages
sidebar.bmp     164x314 welcome / finish sidebar
installer.ico           setup and uninstaller icon
hooks.nsh               NSIS macros for the backup and uninstall-cleanup behaviour
```

The two bitmaps and the icon are generated from `app-icon-src/icon-1024.png` and the CSS brand
tokens, so re-run this after any icon or palette change instead of editing them by hand:

```bash
python app-icon-src/build_installer_assets.py
```

`.github/workflows/windows-installer.yml` builds the installer on `windows-latest`. Pushing a `v*`
tag produces a draft release with the installer and its SHA-256 checksum attached; a manual run
uploads the same files as a workflow artifact. Add the `WINDOWS_CERTIFICATE` (base64 `.pfx`) and
`WINDOWS_CERTIFICATE_PASSWORD` repository secrets to get an Authenticode-signed installer —
without them the build still succeeds, but SmartScreen will warn on first run.

</details>

<details>
<summary><b>Updates, releases and signing keys</b></summary>

<br>

drift updates itself. There is no need to download a new installer once it is installed.

On launch drift quietly asks GitHub whether a newer release exists. If one does, a prompt appears
above the player bar; **Update** downloads the new installer, verifies its signature, and runs it
in passive mode, then **Restart** relaunches into the new version. Settings, the saved server and
the playback queue all survive, and the installer takes a `.bak` of them first regardless.

The same controls live under **Settings -> Updates**, along with a manual **Check for updates**
button and the running version. A failed background check is silent — an offline machine should not
be nagged on every launch.

Updates are only offered from **published** releases, so a draft release is safe to inspect first.

#### Cutting a release

1. Bump `version` in `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json`.
2. Tag and push: `git tag v0.1.4 && git push origin v0.1.4`.
3. The workflow builds the installer and attaches it, its `.sig`, a `.sha256`, and `latest.json`
   to a **draft** release.
4. Review, then publish the release. Existing installs pick it up on their next launch.

#### Update signing keys

The updater will only install a package signed with the private key matching `plugins.updater.pubkey`
in `src-tauri/tauri.conf.json`. CI reads the private key from these repository secrets:

| Secret | Value |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | Contents of the minisign private key file |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Its password, or empty if the key has none |

Without them the build still produces an installer, but no `latest.json`, so nothing is offered to
existing installs. To rotate or regenerate the pair:

```bash
npx tauri signer generate -w ~/.tauri/drift.key
```

Then put the `.pub` contents into `plugins.updater.pubkey` and the private key into the secret.

#### Building locally once updates are enabled

Because `plugins.updater.pubkey` is set, `tauri build` insists on signing the update artifact and
fails with *"A public key has been found, but no private key"* unless it can see the key. The
repository secret only exists inside GitHub Actions, so a local build needs the key in the
environment. In PowerShell, from the repo root:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content -Raw C:\path\to\drift.key
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""
npm run tauri build -- --bundles nsis
```

The variable takes either the key text or a path to the key file. The password variable must be set
even when the key has no password, otherwise the CLI stops to prompt for one.

To build an installer without touching the updater at all, turn the artifact off for that one build:

```powershell
npm run tauri build -- --bundles nsis --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

That produces a normal installer with no signing step and no update package.

> Keep the private key backed up somewhere outside the repo. Losing it means existing installs can
> never be updated again — every user would have to reinstall by hand.

</details>

## Project layout

```
src/                    React UI
  features/auth/        First-run connect screen
  features/layout/      App shell, title bar, navigation
  features/library/     Home, albums, artists, playlists, search, favorites
  features/player/      Playback engine, player bar, queue, Auto DJ, sleep timer
  features/lyrics/      Lyrics panel (sync + plain)
  features/theme/       Theme engine and editor
  features/wrapped/     Yearly Wrapped recap and share card
  features/history/     Local play history
  features/discord/     Discord Rich Presence hook
  features/lastfm/      Last.fm scrobbling hook
  features/settings/    Settings screen and persistence
  features/updates/     In-app updater (background check, prompt, install)
  lib/subsonic/         Subsonic API client
src-tauri/              Tauri/Rust backend (settings, keyring, session, history, Discord IPC)
  installer/            Windows NSIS installer artwork and hooks
app-icon-src/           Icon source art and the scripts that regenerate icons + installer assets
docs/images/            README artwork and screenshots
```

## Contributing

Issues and pull requests are welcome. Please run `npm run build` (typecheck plus bundle) and
`cargo check` inside `src-tauri/` before opening a PR.

<sub>Screenshots use a demo library with made-up artists and generated cover art.</sub>

## License

[MIT](LICENSE)
