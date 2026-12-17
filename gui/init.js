// Read aloud: Desktop GUI half (Psychoscript, zero-build).
//
// Reads the newest assistant response of the routed session and speaks it with
// the Piper TTS engine the server half runs (RPC id "read-aloud"). Migrated
// from the legacy Electron/SolidJS GUI plugin for OpenCode v2.6.0; the old
// sources are kept in ../_legacy-gui-backup/read-aloud-gui/.
//
// The old floating "read selection" button is gone: the Rune host has no DOM
// and no text-selection contribution (the README always said the same). The
// closest replacement is a "Read aloud" row in each assistant message's
// action and context menu (session.message menu), reading that message.

const plugin = require("@opencode/plugin")

const MAX_CHARS_DEFAULT = 6000

// Strips Markdown decoration so Piper reads prose, not syntax.
function cleanMarkdown(input) {
  let text = input
  text = text.replace(/```[\s\S]*?```/g, " Code omitted. ")
  text = text.replace(/`([^`]*)`/g, "$1")
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
  text = text.replace(/^#{1,6}\s+/gm, "")
  text = text.replace(/^\s*[-*+]\s+/gm, "")
  text = text.replace(/^\s*\d+\.\s+/gm, "")
  text = text.replace(/[*_~]{1,3}/g, "")
  text = text.replace(/^\s*\|?[\s:-]+\|[\s|:-]*$/gm, " ")
  text = text.replace(/\|/g, " ")
  text = text.replace(/<[^>]+>/g, " ")
  text = text.replace(/^\s*>\s?/gm, "")
  text = text.replace(/https?:\/\/\S+/g, " link ")
  text = text.replace(/[ \t]+/g, " ")
  text = text.replace(/\n{3,}/g, "\n\n")
  return text.trim()
}

// Cuts at a word boundary past 80% of the limit so the text still ends cleanly.
function truncate(text, max) {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(" ")
  return (space > max * 0.8 ? cut.slice(0, space) : cut).trim() + "."
}

module.exports = plugin.defineWindow((ctx) => {
  const { Server, Sessions, Toast } = ctx.services

  const options = ctx.options || {}
  const maxChars = Math.min(50000, Math.max(200, Number(options.maxChars != null ? options.maxChars : MAX_CHARS_DEFAULT) || MAX_CHARS_DEFAULT))

  // Speaking state lives in a signal so the pill redraws when it flips.
  const speakingChanged = ctx.CreateSignal()
  let speaking = false
  let pill = null
  // Bumped per speak/stop so a stale RPC result cannot flip newer state.
  let generation = 0

  function setSpeaking(value) {
    if (speaking === value) return
    speaking = value
    speakingChanged.Fire()
    if (pill) pill.Refresh()
  }

  // Newest assistant message with real text. The endpoint returns newest
  // first with order=desc, so the first valid message wins.
  async function latestAssistantText(sessionId) {
    const res = await Server.RequestAsync(
      "GET",
      "/api/session/" + Server.EncodeUri(sessionId) + "/message?limit=100&order=desc",
    )
    if (!res.ok) throw new Error(res.error || "Could not read the session messages (" + res.status + ").")
    const body = res.json
    const messages = Array.isArray(body) ? body : body && body.data
    if (!Array.isArray(messages)) return undefined
    for (const message of messages) {
      if (!message || message.type !== "assistant") continue
      // Mid-turn steps are not answers; wait for the finished one.
      if (message.finish === "tool-calls" || message.finish === "error") continue
      const parts = Array.isArray(message.content) ? message.content : []
      const text = parts
        .filter((part) => part && part.type === "text" && typeof part.text === "string")
        .map((part) => part.text)
        .join("\n")
        .trim()
      if (text) return text
    }
    return undefined
  }

  async function speak(text) {
    const prepared = truncate(cleanMarkdown(text), maxChars)
    if (!prepared) {
      Toast.Info("Nothing to read")
      return
    }

    generation += 1
    const token = generation
    setSpeaking(true)
    Toast.Show({ title: "Reading aloud (Piper)", variant: "success", duration: 2.5 })

    try {
      // The server call resolves when Piper finishes playing the text.
      const res = await Server.RpcAsync("read-aloud", "speak", { text: prepared, maxChars })
      if (token !== generation) return
      if (!res.ok) throw new Error(res.error || "The speech engine could not start. Run `npm run setup` in the plugin directory.")
    } catch (error) {
      if (token !== generation) return
      Toast.Error("Could not read the response aloud", String((error && error.message) || error || "Unknown error"))
    } finally {
      if (token === generation) setSpeaking(false)
    }
  }

  function stop() {
    if (!speaking) return
    generation += 1
    setSpeaking(false)
    task.spawn(async () => {
      try {
        await Server.RpcAsync("read-aloud", "stop", {})
      } catch {
        // The server may be restarting; there is nothing to clean up locally.
      }
    })
  }

  async function readLatest() {
    const session = Sessions.Routed()
    if (!session) {
      Toast.Info("Open a session first")
      return
    }
    if (speaking) {
      stop()
      return
    }
    let text
    try {
      text = await latestAssistantText(session.id)
    } catch (error) {
      Toast.Error("Could not read the response aloud", String((error && error.message) || error || "Unknown error"))
      return
    }
    if (!text) {
      Toast.Info("Nothing to read yet")
      return
    }
    await speak(text)
  }

  pill = ctx.AddComposerPill({
    id: "read-aloud",
    order: 10,
    show: () => {
      // Read the signal version so the host redraws the pill on state flips.
      speakingChanged.Version()
      return {
        label: speaking ? "■ Stop" : "🔊 Read aloud",
        title: speaking ? "Stop reading aloud" : "Read the latest response aloud",
      }
    },
    run: () => {
      if (speaking) {
        stop()
        return
      }
      void readLatest()
    },
  })

  ctx.AddCommand({
    id: "read-latest",
    title: "Read latest response aloud",
    description: "Speak the newest assistant response in this session",
    group: "Read aloud",
    slash: { name: "tts" },
    requiresSession: true,
    run: () => readLatest(),
  })

  ctx.AddCommand({
    id: "stop",
    title: "Stop reading aloud",
    group: "Read aloud",
    slash: { name: "tts-stop" },
    run: () => {
      stop()
      return true
    },
  })

  // Per-message reading: a row in each assistant message's action and context
  // menu. run receives (messageId, { sessionId, messageId, role, text }).
  // No local stop() first: the server's speak already kills any running Piper,
  // and the generation token above invalidates the stale result.
  ctx.AddMenuItem({
    menu: "session.message",
    id: "read-message",
    title: "🔊 Read aloud",
    order: 1,
    when: (messageId, context) => !!context && context.role === "assistant",
    run: (messageId, context) => {
      if (!context || !context.text) return
      void speak(context.text)
    },
  })
})
