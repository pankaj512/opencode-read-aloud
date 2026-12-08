# AGENTS.md

Guidance for AI coding agents working in this repository.

## What this is

An OpenCode plugin package named `opencode-read-aloud`. It speaks OpenCode
assistant responses with local Piper text-to-speech in OpenCode Desktop and the
TUI.

## Layout

- `src/index.ts` - server part: registers the `ReadAloudRpc`, spawns Piper.
- `src/gui.tsx` - Desktop GUI part: composer pill, `/tts` commands, selection
  speaker button. Built into `dist/gui-experimental.cjs`.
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
- Build GUI bundle: `npm run build`
- Provision Piper locally: `npm run setup`
- Package check: `npm pack --dry-run`

There is no test, lint, or typecheck command configured. Compile the server and
TUI entries with `esbuild` when changing them; `npm run build` covers the GUI.

## Conventions

- The GUI bundle must not import Node built-ins; it runs in the Desktop
  renderer. Keep filesystem and process access in the server part and pass
  values across the RPC contract.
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
