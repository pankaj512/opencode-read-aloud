# AGENTS.md

Guidance for AI coding agents working in this repository.

## What this is

An OpenCode plugin package named `opencode-read-aloud`. It speaks OpenCode
assistant responses with local Piper text-to-speech in OpenCode Desktop and the
TUI. The Desktop GUI part targets the Psychoscript plugin API (contract 1.20)
and requires OpenCode 2.6 or later.

## Layout

- `src/index.ts` - server part: registers the `ReadAloudRpc`, spawns Piper.
- `gui/plugin.toml` - Desktop GUI manifest (Psychoscript): id, contract, and
  the `server-write` capability.
- `gui/init.js` - Desktop GUI part: composer pill, `/tts` commands, and a
  per-message read-aloud menu item. Zero-build CommonJS that OpenCode Desktop
  loads directly.
- `src/tui.tsx` - TUI part: speaker button, `/tts` commands, auto-read.
- `src/button.tsx` - TUI speaker control.
- `src/piper.ts` - shared option resolution and Piper CLI argument building.
- `src/rpc.ts` - typed RPC contract between the GUI/TUI parts and the server.
- `scripts/setup.mjs` - explicit Piper bootstrap (venv, pinned `piper-tts`,
  validated voice download, private local config write). Never runs during plugin load.
- `voices/*.MODEL_CARD` - attribution only; the voice model is downloaded at
  setup time and is not stored in the repository or npm package.

## Commands

- Install: `npm install`
- Provision Piper locally: `npm run setup`
- Package check: `npm pack --dry-run`

There is no test, lint, or typecheck command configured and no GUI build step:
OpenCode Desktop (2.6+) loads `gui/` directly. Compile the server and TUI
entries with `esbuild` when changing them.

## Conventions

- The GUI part must be CommonJS only (`require`/`module.exports`) and must not
  import Node built-ins; it runs in the sandboxed OpenCode Desktop (Rune) host,
  not in a DOM. Keep filesystem and process access in the server part and pass
  values across the RPC contract. The `./gui-experimental` export must resolve
  to a file named `plugin.toml`. The host does not expose timeline text
  selection to plugins; do not attempt a floating selection button.
- Piper paths are resolved from `~/.config/opencode/read-aloud.json` (written by
  `npm run setup`), then overwritten by plugin options and TUI environment
  variables.
- Piper is invoked as `python -m piper --data-dir <dir> -m <voice> [options] -- <text>`.
  Playback goes to the default audio device; there is no external player.
- Stop must terminate the Piper process promptly (`SIGKILL`).
- Do not commit the virtualenv, voice models, or `node_modules`.

## Licensing

- Plugin source: MIT (`LICENSE`).
- Piper TTS: GPL-3.0-or-later.
- Voice models: see `THIRD-PARTY-NOTICES.md` and the upstream model card.
