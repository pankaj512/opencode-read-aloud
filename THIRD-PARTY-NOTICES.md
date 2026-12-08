# Third-party notices

This project depends on or downloads third-party software and assets. Their
licenses differ from this repository's MIT license.

## Piper TTS (`piper-tts`)

- Project: https://github.com/OHF-Voice/piper1-gpl
- License: GPL-3.0-or-later
- Installed into a user-local virtual environment by `npm run setup`. It is not
  bundled with this package.

## Default voice `en_US-lessac-medium`

- Repository: https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/lessac/medium
- Source dataset: Lessac Blizzard Challenge 2013,
  https://www.cstr.ed.ac.uk/projects/blizzard/2013/lessac_blizzard2013/
- Dataset license:
  https://www.cstr.ed.ac.uk/projects/blizzard/2013/lessac_blizzard2013/license.html

The model (`.onnx`) and configuration (`.onnx.json`) are downloaded from the
upstream repository at setup time. This repository does not redistribute them.
See `voices/en_US-lessac-medium.MODEL_CARD` for the captured model card.

## OpenCode plugin SDK (`@opencode/plugin`)

- Used at build time and referenced at runtime by the host OpenCode application.
- See the OpenCode project for its license terms.

## Dependencies

Runtime and development dependencies keep their own licenses as published in
their respective packages (including `solid-js`, `vite`, and `vite-plugin-solid`).
