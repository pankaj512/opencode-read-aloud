import { existsSync, readFileSync } from "node:fs"
import { spawn, type ChildProcess } from "node:child_process"
import { homedir } from "node:os"
import { join } from "node:path"
import { Plugin } from "@opencode/plugin"
import { ReadAloudRpc } from "./rpc.js"

interface PluginOptions {
  python?: string
  dataDir?: string
  voice?: string
  sentenceSilence?: number
  noNormalize?: boolean
  maxChars?: number
}

interface SpeakInput {
  text?: string
  maxChars?: number
}

function expandHome(path: string): string {
  if (path === "~") return homedir()
  if (path.startsWith("~/")) return join(homedir(), path.slice(2))
  return path
}

function numberOption(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

function localSetup(): PluginOptions {
  const file = expandHome(process.env.OPENCODE_READ_ALOUD_SETUP || "~/.config/opencode/read-aloud.json")
  if (!existsSync(file)) return {}
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as PluginOptions
    return parsed && typeof parsed === "object" ? parsed : {}
  } catch {
    return {}
  }
}

let current: ChildProcess | undefined

function stopCurrent() {
  if (!current) return
  try {
    // Piper runs as a single process; SIGKILL avoids a graceful-shutdown delay.
    current.kill("SIGKILL")
  } catch {
    // It may have already exited.
  }
  current = undefined
}

function runPiper(options: Required<PluginOptions>, text: string): Promise<void> {
  const args = ["-m", "piper", "--data-dir", options.dataDir, "-m", options.voice]

  if (options.sentenceSilence > 0) {
    args.push("--sentence-silence", String(options.sentenceSilence))
  }
  if (options.noNormalize) args.push("--no-normalize")
  args.push("--", text)

  return new Promise<void>((resolve, reject) => {
    let child: ChildProcess
    try {
      // With no output-file option Piper plays through the default audio device.
      child = spawn(options.python, args, { stdio: ["ignore", "ignore", "pipe"] })
    } catch (error) {
      reject(error)
      return
    }

    current = child
    let stderr = ""
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      if (current === child) current = undefined
      if (error) reject(error)
      else resolve()
    }

    child.once("error", finish)
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString()
      if (stderr.length > 2000) stderr = stderr.slice(-2000)
    })
    child.once("exit", (code, signal) => {
      if (signal) finish(new Error(`Piper was interrupted (${signal})`))
      else if (code === 0) finish()
      else finish(new Error(`Piper exited with code ${code}${stderr.trim() ? `: ${stderr.trim().slice(-1000)}` : ""}`))
    })
    if (child.exitCode !== null) finish()
  })
}

export default Plugin.define({
  id: "read-aloud",
  async setup(context) {
    const inputOptions = { ...localSetup(), ...((context.options ?? {}) as PluginOptions) }
    const options: Required<PluginOptions> = {
      python: expandHome(inputOptions.python || "~/.piper-env/bin/python"),
      dataDir: expandHome(inputOptions.dataDir || "~/.piper-env/voices"),
      voice: inputOptions.voice || "en_US-lessac-medium",
      sentenceSilence: numberOption(inputOptions.sentenceSilence, 0, 0, 10),
      noNormalize: inputOptions.noNormalize === true,
      maxChars: numberOption(inputOptions.maxChars, 6000, 200, 50000),
    }

    const registration = await context.rpc.register(ReadAloudRpc, {
      async speak(raw) {
        const input = (raw ?? {}) as SpeakInput
        const maxChars = numberOption(input.maxChars, options.maxChars, 200, 50000)
        const text = String(input.text ?? "").trim().slice(0, maxChars)
        if (!text) return { ok: false }

        stopCurrent()
        try {
          await runPiper(options, text)
          return { ok: true }
        } catch (error) {
          stopCurrent()
          context.log?.("error", `read-aloud: ${String((error as Error)?.message ?? error)}`)
          return { ok: false }
        }
      },
      async stop() {
        stopCurrent()
        return { ok: true }
      },
    })

    return async () => {
      stopCurrent()
      await registration.dispose().catch(() => {})
    }
  },
})
