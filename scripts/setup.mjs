#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const defaultSettings = {
  python: "python3",
  venv: join(homedir(), ".piper-env"),
  voices: join(homedir(), ".piper-env", "voices"),
  voice: "en_US-lessac-medium",
}
const settingsPath = join(homedir(), ".config", "opencode", "read-aloud.json")

function usage() {
  console.log(`Usage: npm run setup -- [options]

Creates a Piper virtual environment, installs piper-tts, and downloads the selected voice.
This is explicit: it never runs automatically when OpenCode starts.

Options:
  --python PATH     Python 3.9–3.13 executable (default: python3)
  --venv PATH       Virtual environment directory (default: ~/.piper-env)
  --voices PATH     Voice directory (default: ~/.piper-env/voices)
  --voice NAME      Piper voice name (default: en_US-lessac-medium)
  --help            Show this help

The resolved paths are saved to ${settingsPath} for the plugin to use.
`)
}

function expandHome(path) {
  if (path === "~") return homedir()
  if (path.startsWith("~/")) return join(homedir(), path.slice(2))
  return resolve(path)
}

function parseArgs(args) {
  const config = { ...defaultSettings }
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === "--help" || arg === "-h") {
      usage()
      process.exit(0)
    }
    if (!["--python", "--venv", "--voices", "--voice"].includes(arg)) {
      throw new Error(`Unknown option: ${arg}`)
    }
    const value = args[index + 1]
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${arg}`)
    config[arg.slice(2)] = value
    index += 1
  }
  config.venv = expandHome(config.venv)
  config.voices = expandHome(config.voices)
  return config
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" })
  if (result.error) throw new Error(`Could not run ${command}: ${result.error.message}`)
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} exited with status ${result.status ?? "unknown"}`)
}

function pythonVersion(python) {
  const result = spawnSync(python, ["-c", "import sys; print('%d.%d' % sys.version_info[:2])"], { encoding: "utf8" })
  if (result.error || result.status !== 0) {
    throw new Error(`Could not run Python executable '${python}'. Install Python 3.9–3.13 or pass --python PATH.`)
  }
  const version = result.stdout.trim()
  const match = /^(\d+)\.(\d+)$/.exec(version)
  if (!match || Number(match[1]) !== 3 || Number(match[2]) < 9 || Number(match[2]) > 13) {
    throw new Error(`Found Python ${version}, but Piper setup requires Python 3.9–3.13. Pass a compatible executable with --python PATH.`)
  }
  return version
}

try {
  const config = parseArgs(process.argv.slice(2))
  const version = pythonVersion(config.python)
  const python = join(config.venv, "bin", "python")
  const voiceModel = join(config.voices, `${config.voice}.onnx`)
  const voiceConfig = `${voiceModel}.json`

  console.log(`Using Python ${version} (${config.python})`)
  mkdirSync(dirname(config.venv), { recursive: true })
  if (!existsSync(python)) {
    console.log(`Creating virtual environment: ${config.venv}`)
    run(config.python, ["-m", "venv", config.venv])
  }

  console.log("Installing Piper TTS 1.9.0 (GPL-3.0-or-later)")
  run(python, ["-m", "pip", "install", "piper-tts==1.9.0"])

  mkdirSync(config.voices, { recursive: true })
  if (!existsSync(voiceModel) || !existsSync(voiceConfig)) {
    console.log(`Downloading voice ${config.voice} (voice model is about 63 MB)`)
    run(python, ["-m", "piper.download_voices", "--download-dir", config.voices, config.voice])
  } else {
    console.log(`Voice already present: ${config.voice}`)
  }

  const pluginConfig = {
    python,
    dataDir: config.voices,
    voice: config.voice,
  }
  mkdirSync(dirname(settingsPath), { recursive: true })
  writeFileSync(settingsPath, `${JSON.stringify(pluginConfig, null, 2)}\n`)
  console.log(`\nPiper is ready. Wrote local settings to ${settingsPath}`)
  console.log("Restart/reload OpenCode to use Piper in Desktop and the TUI.")
} catch (error) {
  console.error(`\nPiper setup failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
