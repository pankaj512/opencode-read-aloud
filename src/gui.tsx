import { ComposerPill, Command, Plugin } from "@opencode/plugin/gui"
import { createSignal, onCleanup } from "solid-js"
import { ReadAloudRpc } from "./rpc"

const SELECTION_BUTTON_ID = "read-aloud-selection-button"
const MAX_CHARS_DEFAULT = 6000

function cleanMarkdown(input: string): string {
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

function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(" ")
  return (space > max * 0.8 ? cut.slice(0, space) : cut).trim() + "."
}

function latestAssistantText(session: any): string | undefined {
  const messages = session?.server?.data?.session?.message?.list?.(session.id)
  if (!Array.isArray(messages) || messages.length === 0) return undefined

  const assistant = messages
    .filter((message: any) => message?.type === "assistant")
    .sort((a: any, b: any) => (b?.time?.created ?? 0) - (a?.time?.created ?? 0))[0]

  if (!assistant || assistant.finish === "tool-calls" || assistant.finish === "error") return undefined
  const text = (assistant.content ?? [])
    .filter((part: any) => part?.type === "text")
    .map((part: any) => part.text)
    .join("\\n")
  return text.trim() || undefined
}

export default Plugin.define({
  setup(ctx: any) {
    const [speaking, setSpeaking] = createSignal(false)
    let generation = 0
    let selectedText = ""
    let selectionButton: HTMLButtonElement | undefined
    let hideSelectionTimer: ReturnType<typeof setTimeout> | undefined

    const options = ctx.options ?? {}
    const maxChars = Math.max(200, Number(options.maxChars ?? MAX_CHARS_DEFAULT) || MAX_CHARS_DEFAULT)

    function rpc() {
      const client = ctx.client
      if (!client || typeof client.rpc !== "function") return undefined
      return client.rpc(ReadAloudRpc)
    }

    function report(error: unknown) {
      ctx.toast.show({
        variant: "error",
        title: "Could not read the response aloud",
        description: String((error as any)?.message ?? error ?? "Unknown error"),
      })
    }

    function stop() {
      generation += 1
      setSpeaking(false)
      const api = rpc()
      if (!api) return
      try {
        void api.stop({}).catch(() => {})
      } catch {
        // The server may be restarting; there is nothing to clean up locally.
      }
    }

    function speak(text: string) {
      const prepared = truncate(cleanMarkdown(text), maxChars)
      if (!prepared) {
        ctx.toast.show({ title: "Nothing to read" })
        return
      }
      const api = rpc()
      if (!api) {
        ctx.toast.show({
          variant: "error",
          title: "Text-to-speech is unavailable",
          description: "The read-aloud server plugin is not connected.",
        })
        return
      }
      generation += 1
      const token = generation
      setSpeaking(true)
      ctx.toast.show({ variant: "success", title: "Reading aloud (Piper)", duration: 2500 })
      try {
        void api.speak({ text: prepared, maxChars })
          .then((result: any) => {
            if (token !== generation) return
            if (result?.ok === false) {
              setSpeaking(false)
              report(new Error("The speech engine could not start. Run `npm run setup` in the plugin directory."))
            }
          })
          .catch((error: unknown) => {
            if (token !== generation) return
            setSpeaking(false)
            report(error)
          })
          .finally(() => {
            if (token === generation) setSpeaking(false)
          })
      } catch (error) {
        if (token !== generation) return
        setSpeaking(false)
        report(error)
      }
    }

    function clearSelectionButton() {
      if (hideSelectionTimer) clearTimeout(hideSelectionTimer)
      hideSelectionTimer = undefined
      selectionButton?.remove()
      selectionButton = undefined
      selectedText = ""
    }

    function selectionIsInEditable(target: EventTarget | null): boolean {
      return target instanceof Element && !!target.closest("input, textarea, select, [contenteditable='true'], [role='textbox']")
    }

    function ensureSelectionButton(): HTMLButtonElement {
      if (selectionButton?.isConnected) return selectionButton
      const button = document.createElement("button")
      button.id = SELECTION_BUTTON_ID
      button.type = "button"
      button.title = "Read selected text aloud"
      button.setAttribute("aria-label", "Read selected text aloud")
      button.textContent = "🔊"
      Object.assign(button.style, {
        position: "fixed",
        zIndex: "2147483647",
        width: "34px",
        height: "34px",
        padding: "0",
        border: "1px solid rgba(255,255,255,.18)",
        borderRadius: "8px",
        background: "#252932",
        color: "#f4f4f5",
        boxShadow: "0 4px 16px rgba(0,0,0,.32)",
        cursor: "pointer",
        fontSize: "16px",
        lineHeight: "32px",
        textAlign: "center",
      })
      button.addEventListener("mousedown", (event) => {
        event.preventDefault()
        event.stopPropagation()
      })
      button.addEventListener("click", (event) => {
        event.preventDefault()
        event.stopPropagation()
        const text = selectedText
        clearSelectionButton()
        if (text) speak(text)
      })
      button.addEventListener("mouseenter", () => {
        if (hideSelectionTimer) clearTimeout(hideSelectionTimer)
        hideSelectionTimer = undefined
      })
      button.addEventListener("mouseleave", scheduleSelectionButtonHide)
      document.body.appendChild(button)
      selectionButton = button
      return button
    }

    function scheduleSelectionButtonHide() {
      if (hideSelectionTimer) clearTimeout(hideSelectionTimer)
      hideSelectionTimer = setTimeout(() => {
        const selection = window.getSelection()
        if (!selection || selection.isCollapsed || !selection.toString().trim()) clearSelectionButton()
      }, 250)
    }

    function updateSelectionButton(event?: Event) {
      if (event && selectionIsInEditable(event.target)) {
        clearSelectionButton()
        return
      }
      const selection = window.getSelection()
      const text = selection?.toString().trim()
      if (!selection || !text || selection.isCollapsed || selection.rangeCount === 0) {
        if (!selectionButton?.matches(":hover")) clearSelectionButton()
        return
      }
      const rect = selection.getRangeAt(0).getBoundingClientRect()
      if (!rect.width && !rect.height) {
        clearSelectionButton()
        return
      }
      selectedText = text
      const button = ensureSelectionButton()
      button.style.left = `${Math.min(window.innerWidth - 42, Math.max(8, rect.right - 17))}px`
      button.style.top = `${Math.min(window.innerHeight - 42, Math.max(8, rect.top - 42))}px`
      if (hideSelectionTimer) clearTimeout(hideSelectionTimer)
      hideSelectionTimer = undefined
    }

    document.addEventListener("mouseup", updateSelectionButton)
    document.addEventListener("keyup", updateSelectionButton)
    document.addEventListener("selectionchange", updateSelectionButton)

    function readLatest() {
      const session = ctx.sessions.current()
      if (!session) {
        ctx.toast.show({ title: "Open a session first" })
        return
      }
      if (speaking()) {
        stop()
        return
      }
      const text = latestAssistantText(session)
      if (!text) {
        ctx.toast.show({ title: "Nothing to read yet" })
        return
      }
      speak(text)
    }

    ctx.add(ComposerPill, {
      id: "read-aloud",
      order: 10,
      show: (input: any) => ({
        label: speaking() ? "■ Stop" : "🔊 Read aloud",
        title: speaking() ? "Stop reading aloud" : "Read the latest response aloud",
        run: () => {
          if (speaking()) return stop()
          const text = latestAssistantText(input.session)
          if (!text) {
            ctx.toast.show({ title: "Nothing to read yet" })
            return
          }
          speak(text)
        },
      }),
    })

    ctx.add(Command, () => ({
      id: "read-latest",
      title: "Read latest response aloud",
      description: "Speak the newest assistant response in this session",
      group: "Read aloud",
      slash: { name: "tts" },
      run: readLatest,
    }))

    ctx.add(Command, () => ({
      id: "stop",
      title: "Stop reading aloud",
      group: "Read aloud",
      slash: { name: "tts-stop" },
      run: stop,
    }))

    onCleanup(() => {
      document.removeEventListener("mouseup", updateSelectionButton)
      document.removeEventListener("keyup", updateSelectionButton)
      document.removeEventListener("selectionchange", updateSelectionButton)
      clearSelectionButton()
      stop()
    })

    return () => {
      document.removeEventListener("mouseup", updateSelectionButton)
      document.removeEventListener("keyup", updateSelectionButton)
      document.removeEventListener("selectionchange", updateSelectionButton)
      clearSelectionButton()
      stop()
    }
  },
})
