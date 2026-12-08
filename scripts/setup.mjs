#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import {
  closeSync,
  existsSync,
  fsyncSync,
  unlinkSync,
  lstatSync,
  mkdirSync,
  openSync,
  renameSync,
  writeSync,
} from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"

const VOICE_PATTERN = /^[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+){2,}$/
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
  --voices PATH     Piper voice directory (default: ~/.piper-env/voices)
  --voice NAME      Piper voice identifier, e.g. en_US-lessac-medium
  --help            Show this help

Settings are saved to ${settingsPath}.
`)
}

function expandHome(path) {
  if (path === "~") return homedir()
  if (path.startsWith("~/")) return join(homedir(), path.slice(2))
  return resolve(path)
}

function isInside(parent, candidate) {
  const rel = relative(parent, candidate)
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))
}

function validateVoice(voice) {
  if (!VOICE_PATTERN.test(voice)) {
    throw new Error(`Invalid voice name '${voice}'. Use letters, digits, underscores and hyphens, e.g. en_US-lessac-medium.`)
  }
  return voice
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
  config.voice = validateVoice(config.voice)
  return config
}

function run(command, args, timeout = 15 * 60 * 1000) {
  const result = spawnSync(command, args, { stdio: "inherit", timeout })
  if (result.error) {
    if (result.error.code === "ETIMEDOUT") throw new Error(`${command} timed out`)
    throw new Error(`Could not run ${command}: ${result.error.message}`)
  }
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited with status ${result.status ?? "unknown"}`)
  }
}

function pythonVersion(python) {
  const result = spawnSync(python, ["-c", "import sys; print('%d.%d' % sys.version_info[:2])"], {
    encoding: "utf8",
    timeout: 30_000,
  })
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

function assertNotSymlink(path) {
  try {
    if (lstatSync(path).isSymbolicLink()) {
      throw new Error(`Refusing to write ${path}: it is a symbolic link. Remove it and run setup again.`)
    }
  } catch (error) {
    if (error && error.code !== "ENOENT") throw error
  }
}

function writeSettings(path, contents) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  assertNotSymlink(path)
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`
  const fd = openSync(temp, "wx", 0o600)
  try {
    writeSync(fd, contents)
    fsyncSync(fd)
  } catch (error) {
    try {
      closeSync(fd)
    } finally {
      try {
        unlinkSync(temp)
      } catch {
        // Preserve the original write error.
      }
    }
    throw error
  }
  closeSync(fd)
  try {
    // Recheck before replacement in case the path changed during the write.
    assertNotSymlink(path)
    renameSync(temp, path)
  } catch (error) {
    try {
      unlinkSync(temp)
    } catch {
      // Preserve the original rename/path error.
    }
    throw error
  }
}

try {
  const config = parseArgs(process.argv.slice(2))
  const version = pythonVersion(config.python)
  const python = join(config.venv, "bin", "python")
  const voicesDir = resolve(config.voices)
  const voiceModel = resolve(voicesDir, `${config.voice}.onnx`)
  const voiceConfig = `${voiceModel}.json`

  if (!isInside(voicesDir, voiceModel) || !isInside(voicesDir, voiceConfig)) {
    throw new Error(`Voice paths must stay inside ${voicesDir}`)
  }

  console.log(`Using Python ${version} (${config.python})`)
  mkdirSync(dirname(config.venv), { recursive: true })
  if (!existsSync(python)) {
    console.log(`Creating virtual environment: ${config.venv}`)
    run(config.python, ["-m", "venv", config.venv])
  }

  console.log("Installing Piper TTS 1.9.0 (GPL-3.0-or-later)")
  run(python, ["-m", "pip", "install", "piper-tts==1.9.0"], 15 * 60 * 1000)

  mkdirSync(config.voices, { recursive: true })
  if (!existsSync(voiceModel) || !existsSync(voiceConfig)) {
    console.log(`Downloading voice ${config.voice} (voice model is about 63 MB)`)
    run(python, ["-m", "piper.download_voices", "--download-dir", config.voices, config.voice], 15 * 60 * 1000)
  } else {
    console.log(`Voice already present: ${config.voice}`)
  }

  const pluginConfig = {
    python,
    dataDir: config.voices,
    voice: config.voice,
  }
  writeSettings(settingsPath, `${JSON.stringify(pluginConfig, null, 2)}\n`)
  console.log(`\nPiper is ready. Wrote local settings to ${settingsPath}`)
  console.log("Restart/reload OpenCode to use Piper in Desktop and the TUI.")
} catch (error) {
  console.error(`\nPiper setup failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
