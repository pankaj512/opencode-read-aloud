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

let generation = 0
let active: { child: ChildProcess; cancel: () => void } | undefined
let operationQueue: Promise<void> = Promise.resolve()

function stopCurrent() {
  generation += 1
  const running = active
  active = undefined
  if (!running) return
  running.cancel()
  try {
    running.child.kill("SIGKILL")
  } catch {
    // It may have already exited.
  }
}

function runPiper(options: Required<PluginOptions>, text: string, token: number): Promise<boolean> {
  const args = ["-m", "piper", "--data-dir", options.dataDir, "-m", options.voice]
  if (options.sentenceSilence > 0) args.push("--sentence-silence", String(options.sentenceSilence))
  if (options.noNormalize) args.push("--no-normalize")
  args.push("--", text)

  return new Promise<boolean>((resolve) => {
    let child: ChildProcess
    try {
      child = spawn(options.python, args, { stdio: ["ignore", "ignore", "pipe"] })
    } catch {
      resolve(false)
      return
    }

    let settled = false
    const settle = (ok: boolean) => {
      if (settled) return
      settled = true
      if (active?.child === child) active = undefined
      resolve(ok)
    }
    active = { child, cancel: () => settle(false) }

    // Keep stderr drained while bounding retained diagnostics/memory.
    let stderr = ""
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString()}`.slice(-2000)
    })
    child.once("error", () => settle(false))
    child.once("exit", (code, signal) => {
      if (token !== generation) {
        settle(false)
        return
      }
      if (signal) settle(false)
      else settle(code === 0)
    })
    if (child.exitCode !== null) settle(child.exitCode === 0)
  })
}

function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const next = operationQueue.then(operation, operation)
  operationQueue = next.then(() => undefined, () => undefined)
  return next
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
        if (typeof input.text !== "string" || input.text.length > 50000) return { ok: false }
        const maxChars = numberOption(input.maxChars, options.maxChars, 200, 50000)
        const text = input.text.trim().slice(0, maxChars)
        if (!text) return { ok: false }

        // Invalidate and kill current playback immediately; serialize the replacement.
        stopCurrent()
        const token = generation
        return enqueue(async () => {
          // A newer speak or stop may have arrived while this request was queued.
          if (token !== generation) return { ok: false }
          const ok = await runPiper(options, text, token)
          if (!ok && token === generation) {
            context.log?.("error", "read-aloud: Piper could not play the requested text")
          }
          return { ok }
        })
      },
      async stop() {
        stopCurrent()
        // Any queued speak carries an earlier token and will be discarded.
        return { ok: true }
      },
    })

    return async () => {
      stopCurrent()
      await registration.dispose().catch(() => {})
    }
  },
})
