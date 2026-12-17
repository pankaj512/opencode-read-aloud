# OpenCode Read Aloud

Read OpenCode responses aloud with [Piper](https://github.com/OHF-Voice/piper1-gpl), a local neural text-to-speech engine. This plugin supports **OpenCode Desktop** and the **OpenCode TUI**, and reads the latest assistant response or a specific message aloud.

Speech synthesis runs locally through Piper and plays through the machine's default audio device. The plugin does not send response text to an online TTS service.

## Features

- Desktop composer pill to read the latest assistant response or stop playback.
- Desktop context menu: right-click any assistant message and choose **🔊 Read aloud**.
- TUI speaker button, `/tts` commands, and optional automatic reading.
- Piper's `--sentence-silence` and `--no-normalize` options.
- Default voice: `en_US-lessac-medium`, downloaded during explicit setup (not stored in this Git repo or npm package).

## Requirements

- OpenCode 2.6.0 or later; the Desktop GUI part uses the Psychoscript plugin format introduced in that release.
- Node.js 20 or later (for the setup script).
- Python 3.9–3.13 available on PATH, or a compatible Python executable passed using `--python`.
- Internet access for the one-time Piper install and default voice download.
- An audio output device supported by Piper/ONNX Runtime.

Piper TTS 1.9.0 declares Python `>=3.9` and publishes classifiers through 3.13. The setup script installs that pinned version and deliberately limits itself to Python 3.9–3.13. Change the pin in `scripts/setup.mjs` if a newer Piper release fits your environment.

## Install and set up

1. Install with the OpenCode CLI, which adds the plugin to your global config and installs it:

   ```sh
   opencode plugin add github:pankaj512/opencode-read-aloud#semver:^2.0.0
   ```

   Or add it to your OpenCode config (`~/.config/opencode/opencode.jsonc`) manually:

   ```jsonc
   {
     "$schema": "https://opencode.ai/config.json",
     "plugins": ["github:pankaj512/opencode-read-aloud#semver:^2.0.0"]
   }
   ```

   If you already have a config, add only that one string to its existing `plugins` array.

   > **Note:** this plugin is distributed from GitHub, not from npm. The unscoped npm name `opencode-read-aloud` belongs to an unrelated project, so adding the bare name to `plugins` installs the wrong package.

2. Install the package's Piper environment and default voice once. This explicit step creates `~/.piper-env`, installs `piper-tts`, downloads the voice and writes resolved settings to `~/.config/opencode/read-aloud.json`:

   ```sh
   npm_config_allow_git=all npm exec --yes --package=github:pankaj512/opencode-read-aloud -- opencode-read-aloud-setup
   ```

   npm 12 and later refuse to fetch Git dependencies by default (`allow-git=none`); the environment variable opts this one command in. OpenCode itself does not need it — `opencode plugin add` fetches Git packages through its own installer.

   From a local clone, setup is:

   ```sh
   npm install
   npm run setup
   ```

3. Restart/reload OpenCode. The server plugin and TUI use the saved Piper paths; Desktop sends speech requests to the server plugin over RPC. On first load, OpenCode Desktop asks you to enable the plugin and approve its `server-write` capability, which lets the Desktop GUI call the plugin's own RPC methods; approve it to use the Desktop pill.

The default voice model is about 63 MB. `npm run setup` is safe to run again; it reuses the virtualenv and only downloads the voice if the model/config files are absent.

### Choose a different Python, voice, or directory

```sh
npm run setup -- --python python3.12 --voice en_GB-alan-medium
```

Options:

- `--python PATH`: Python 3.9–3.13 executable (default `python3`).
- `--venv PATH`: venv directory (default `~/.piper-env`).
- `--voices PATH`: Piper voice directory (default `~/.piper-env/voices`).
- `--voice NAME`: Piper identifier (default `en_US-lessac-medium`); only letters, digits, underscores, and hyphens are accepted to prevent path traversal.

Setup writes the resulting `python`, `dataDir`, and `voice` paths to `~/.config/opencode/read-aloud.json`. You can instead set `OPENCODE_READ_ALOUD_SETUP` to point to another JSON config file.

## Updating

OpenCode checks this plugin on startup and every 24 hours and installs newer
versions inside the `^2.0.0` range automatically, then reloads it. You can also
check or update by hand:

```sh
opencode plugin check
opencode plugin update
```

A range only moves to versions inside it, and if a new version fails to load,
OpenCode keeps the previous version installed and running. To pin a specific
release, use an exact tag (`github:pankaj512/opencode-read-aloud#semver:2.1.0`)
or a commit hash; exact revisions stop auto-updating until you change them.

## Use it

### OpenCode Desktop

- Click **🔊 Read aloud** above the composer to read the newest assistant answer.
- While it is speaking, the pill becomes **■ Stop**. Click it to stop Piper immediately.
- Right-click any assistant message and choose **🔊 Read aloud** to read that message.
- `/tts` reads the latest answer; `/tts-stop` stops playback.

**Note:** the floating speaker button for selected text that 1.x showed in Desktop is gone in 2.0. OpenCode 2.6's Desktop runtime does not expose timeline text selection to plugins, so a plugin cannot detect what you highlighted.

### OpenCode TUI

- Click the **🔊 Read aloud** button above the composer to read the newest final assistant message; click **■ Stop** to stop.
- `/tts-repeat` reads the latest response; `/tts-stop` stops speech.
- Automatic reading is off by default. `/tts-on` enables it, `/tts-off` disables it, and `/tts` toggles it.
- `/tts-mode full` reads the full response (up to the configured character cap); `/tts-mode summary` reads the first three sentences.

Both surfaces skip intermediate assistant messages that end in tool calls. Markdown is cleaned before playback; fenced code is omitted.

## Configuration

### Plugin options

Add options using the OpenCode object plugin entry form:

```jsonc
{
  "plugins": [
    {
      "package": "opencode-read-aloud",
      "options": {
        "sentenceSilence": 0.3,
        "noNormalize": false,
        "maxChars": 6000
      }
    }
  ]
}
```

| Option | Default | Meaning |
| --- | --- | --- |
| `python` | Setup file value, otherwise `~/.piper-env/bin/python` | Python executable inside the Piper virtualenv |
| `dataDir` | Setup file value, otherwise `~/.piper-env/voices` | Piper voice data directory |
| `voice` | Setup file value, otherwise `en_US-lessac-medium` | Voice model name |
| `sentenceSilence` | `0` | Seconds of silence between sentences; passes `--sentence-silence` |
| `noNormalize` | `false` | Disable volume normalization; passes `--no-normalize` |
| `maxChars` | `6000` | Maximum characters sent to Piper per read |

### Environment variables

The TUI also accepts these environment variables (they override values saved by setup):

| Variable | Meaning |
| --- | --- |
| `OPENCODE_TTS_PYTHON` | Piper Python executable |
| `OPENCODE_TTS_DATA_DIR` | Voice directory |
| `OPENCODE_TTS_VOICE` | Voice identifier |
| `OPENCODE_TTS_SENTENCE_SILENCE` | Seconds of silence between sentences |
| `OPENCODE_TTS_NO_NORMALIZE` | Set to `1`, `true`, `yes`, or `on` to disable normalization |
| `OPENCODE_TTS_MAX_CHARS` | Maximum characters per read |
| `OPENCODE_READ_ALOUD_SETUP` | Alternate path to the JSON setup file |

## Build from source

```sh
git clone https://github.com/pankaj512/opencode-read-aloud.git
cd opencode-read-aloud
npm install
```

There is no build step: OpenCode Desktop loads the GUI part (`gui/`) directly as zero-build Psychoscript. The Python environment and voice download are separate; use `npm run setup` only when you want to set up Piper on that machine.

## Voice license and attribution

The `en_US-lessac-medium` model is distributed by the [Piper voices repository](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/lessac/medium). Its model card lists the source dataset and terms: the [Lessac Blizzard Challenge 2013 dataset](https://www.cstr.ed.ac.uk/projects/blizzard/2013/lessac_blizzard2013/) and its [license](https://www.cstr.ed.ac.uk/projects/blizzard/2013/lessac_blizzard2013/license.html). The model is downloaded at setup time from the upstream Piper voice repository; this project does not redistribute the model file. Check the upstream model card and dataset terms for the voice you choose.

Piper TTS itself is licensed under GPL-3.0-or-later. This plugin's source code is MIT-licensed. These are separate works and licenses; review their terms when redistributing.

## Development and releases

- The GUI part has no build step; edit `gui/init.js` and `gui/plugin.toml` directly.
- `npm run setup` provisions Piper and downloads the default voice for local testing.
- Before publishing, run `npm install` and `npm pack --dry-run`; verify plugin exports and test installation against the target OpenCode release.
- Create a GitHub release from a `v*` tag; the workflow uses the `release` GitHub Environment and requires reviewers to be configured there. Its GitHub Actions are pinned to immutable commit SHAs.
- Distribution is from GitHub tags via `#semver:` ranges. The package is not published to npm: the unscoped npm name belongs to an unrelated project. If npm distribution is ever adopted, pick a scoped name (such as `@pankaj512/read-aloud`) and update the install instructions and `opencode.example.jsonc` above.
- Do not include the user's Piper venv, voice models, `node_modules`, or local setup config in the package.

## License

The plugin source in this repository is licensed under the [MIT License](LICENSE). Piper and voice models have their own licenses as noted above.
