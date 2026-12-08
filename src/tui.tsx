import { existsSync, readFileSync } from "node:fs"
import { createSignal } from "solid-js"
import { spawn, type ChildProcess } from "node:child_process"
import { Plugin } from "@opencode/plugin/tui"
import { renderSpeakButton } from "./button.js"
import { piperArgs, resolvePiperOptions } from "./piper.js"

type Mode = "full" | "summary"
type Settings = { enabled: boolean; mode: Mode }

const setupConfig = (() => {
  try {
    const configuredPath = process.env.OPENCODE_READ_ALOUD_SETUP || `${process.env.HOME || "~"}/.config/opencode/read-aloud.json`
    const path = configuredPath === "~" ? process.env.HOME || configuredPath
      : configuredPath.startsWith("~/") ? `${process.env.HOME || "~"}/${configuredPath.slice(2)}`
      : configuredPath
    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown> : {}
  } catch {
    return {}
  }
})()
const piper = resolvePiperOptions({
  python: process.env.OPENCODE_TTS_PYTHON || String(setupConfig.python || ""),
  dataDir: process.env.OPENCODE_TTS_DATA_DIR || String(setupConfig.dataDir || ""),
  voice: process.env.OPENCODE_TTS_VOICE || String(setupConfig.voice || ""),
  sentenceSilence: process.env.OPENCODE_TTS_SENTENCE_SILENCE,
  noNormalize: ["1", "true", "yes", "on"].includes((process.env.OPENCODE_TTS_NO_NORMALIZE || "").trim().toLowerCase()),
  maxChars: process.env.OPENCODE_TTS_MAX_CHARS,
})

function cleanMarkdown(input: string): string {
  return input
    .replace(/```[\s\S]*?```/g, " Code omitted. ")
    .replace(/~~~[\s\S]*?~~~/g, " Code omitted. ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/^\s*\|?[\s:|-]{3,}\|?\s*$/gm, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/^\s*([-*_])\1{2,}\s*$/gm, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/[*_~]/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/\|/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim()
}

function summarize(text: string): string {
  const sentences = text.match(/[^.!?\n]+[.!?]+/g)
  const picked = sentences?.length ? sentences.slice(0, 3).join(" ") : text
  return picked.length > 700 ? picked.slice(0, 700).replace(/\s+\S*$/, "") : picked
}

function trimTo(text: string, limit: number): string {
  if (text.length <= limit) return text
  return text.slice(0, limit).replace(/\s+\S*$/, "")
}

export default Plugin.define({
  id: "read-aloud",
  setup(context) {
    const [settings, updateSettings] = context.storage.store<Settings>("read-aloud-v2", {
      initial: { enabled: false, mode: "full" },
    })
    const [speaking, setSpeaking] = createSignal(false)
    let player: ChildProcess | null = null
    const lastSpoken = new Map<string, string>()
    let reportedError = false

    function stop() {
      const currentPlayer = player
      player = null
      currentPlayer?.kill("SIGKILL")
      setSpeaking(false)
    }

    function showError(message: string) {
      if (reportedError) return
      reportedError = true
      context.ui.toast.show({ title: "Read aloud", message, variant: "error" })
    }

    function play(raw: string): boolean {
      const cleaned = cleanMarkdown(raw)
      const text = settings.mode === "summary" ? summarize(cleaned) : trimTo(cleaned, piper.maxChars)
      if (!text.trim()) return false
      stop()

      let piperProcess: ChildProcess
      try {
        piperProcess = spawn(piper.python, piperArgs(piper, text), { stdio: ["ignore", "ignore", "pipe"] })
      } catch (error) {
        showError(`Could not start Piper (${piper.python}): ${error instanceof Error ? error.message : String(error)}`)
        return false
      }
      player = piperProcess
      reportedError = false
      setSpeaking(true)
      piperProcess.on("error", (error) => {
        if (player === piperProcess) player = null
        setSpeaking(false)
        showError(`Could not start Piper (${piper.python}): ${error.message}`)
      })
      piperProcess.stderr?.on("data", (chunk: Buffer) => {
        const detail = chunk.toString().trim()
        if (detail) showError(`Piper failed: ${detail.slice(0, 300)}`)
      })
      piperProcess.on("exit", (code) => {
        if (player === piperProcess) player = null
        setSpeaking(false)
        if (code && code !== 0) showError(`Piper exited with status ${code}`)
      })
      return true
    }

    async function lastAssistant(sessionID: string): Promise<{ id: string; text: string } | null> {
      await context.data.session.message.sync(sessionID)
      const messages = context.data.session.message.list(sessionID) ?? []
      let newest: any = null
      for (const message of messages as any[]) {
        if (message?.type !== "assistant") continue
        if (!newest || (message.time?.created ?? 0) > (newest.time?.created ?? 0)) newest = message
      }
      if (!newest || newest.finish === "tool-calls" || newest.finish === "error") return null
      const text = (newest.content ?? [])
        .filter((part: any) => part?.type === "text" && typeof part.text === "string")
        .map((part: any) => part.text)
        .join("\n")
      return text.trim() ? { id: String(newest.id), text } : null
    }

    const inFlight = new Set<string>()
    async function speakSession(sessionID: string, force = false) {
      if (!force && !settings.enabled) return
      if (inFlight.has(sessionID)) return
      inFlight.add(sessionID)
      try {
        const last = await lastAssistant(sessionID)
        if (!last || (!force && lastSpoken.get(sessionID) === last.id)) return
        if (play(last.text)) {
          lastSpoken.set(sessionID, last.id)
          if (lastSpoken.size > 100) {
            const oldest = lastSpoken.keys().next()
            if (!oldest.done) lastSpoken.delete(oldest.value)
          }
        }
      } finally {
        inFlight.delete(sessionID)
      }
    }

    function currentSessionID(): string | undefined {
      const route = (context.ui.router as any)?.current?.() ?? (context as any).route?.current
      return route?.sessionID ?? route?.params?.sessionID
    }

    function currentModeLabel(): string {
      return settings.mode === "summary" ? "summary (first 3 sentences)" : "full"
    }

    async function readLatest(sessionID: string) {
      const last = await lastAssistant(sessionID)
      if (!last || !play(last.text)) context.ui.toast.show({ message: "Nothing to read", variant: "warning" })
    }

    const removeButton = context.ui.slot({
      append: "session.composer.top",
      render: () => renderSpeakButton({
        speaking,
        theme: context.theme,
        play: () => {
          const sessionID = currentSessionID()
          if (!sessionID) {
            context.ui.toast.show({ message: "Open a session first", variant: "warning" })
            return
          }
          void readLatest(sessionID).catch(() => {})
        },
        stop,
      }),
    })

    function sessionDone(event: any) {
      try {
        const sessionID = event?.data?.sessionID ?? event?.properties?.sessionID
        if (!sessionID) return
        const root = context.data.session.root(sessionID)
        if (root && root !== sessionID) return
        void speakSession(sessionID).catch(() => {})
      } catch {
        // Ignore transient session lookup failures.
      }
    }
    const stopIdle = context.data.on("session.idle", sessionDone)
    const stopSucceeded = context.data.on("session.execution.succeeded", sessionDone)

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "read-aloud.toggle",
          title: "Read aloud: toggle",
          group: "Read aloud",
          palette: true,
          slash: { name: "tts" },
          run: async () => {
            const next = !settings.enabled
            stop()
            await updateSettings((draft) => { draft.enabled = next })
            context.ui.toast.show({
              message: next ? `Automatic reading enabled (${currentModeLabel()})` : "Automatic reading disabled; use the speaker button",
              variant: "info",
            })
          },
        },
        {
          id: "read-aloud.on", title: "Read aloud: enable", group: "Read aloud", palette: true,
          slash: { name: "tts-on" },
          run: async () => {
            await updateSettings((draft) => { draft.enabled = true })
            context.ui.toast.show({ message: `Automatic reading enabled (${currentModeLabel()})`, variant: "success" })
          },
        },
        {
          id: "read-aloud.off", title: "Read aloud: disable", group: "Read aloud", palette: true,
          slash: { name: "tts-off" },
          run: async () => {
            stop()
            await updateSettings((draft) => { draft.enabled = false })
            context.ui.toast.show({ message: "Automatic reading disabled", variant: "info" })
          },
        },
        {
          id: "read-aloud.stop", title: "Read aloud: stop speaking", group: "Read aloud", palette: true,
          slash: { name: "tts-stop" },
          run: async () => {
            stop()
            context.ui.toast.show({ message: "Stopped", variant: "info" })
          },
        },
        {
          id: "read-aloud.repeat", title: "Read aloud: repeat last response", group: "Read aloud", palette: true,
          slash: { name: "tts-repeat" },
          run: async () => {
            const sessionID = currentSessionID()
            if (!sessionID) {
              context.ui.toast.show({ message: "Open a session first", variant: "warning" })
              return
            }
            await readLatest(sessionID)
          },
        },
        {
          id: "read-aloud.mode", title: "Read aloud: set mode", group: "Read aloud", palette: true,
          slash: { name: "tts-mode", arguments: true },
          run: async (input) => {
            const value = (input ?? "").trim().toLowerCase()
            if (value !== "full" && value !== "summary") {
              context.ui.toast.show({ message: `Mode: ${currentModeLabel()}. Use /tts-mode full or /tts-mode summary`, variant: "info" })
              return
            }
            await updateSettings((draft) => { draft.mode = value as Mode })
            context.ui.toast.show({ message: `Read aloud mode: ${value}`, variant: "success" })
          },
        },
      ],
    }))

    return () => {
      stopIdle()
      stopSucceeded()
      if (typeof removeButton === "function") removeButton()
      stop()
    }
  },
})
