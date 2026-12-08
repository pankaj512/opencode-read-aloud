import { homedir } from "node:os"
import { join } from "node:path"

export interface PiperOptions {
  python?: string
  dataDir?: string
  voice?: string
  sentenceSilence?: number
  noNormalize?: boolean
  maxChars?: number
}

export interface ResolvedPiperOptions {
  python: string
  dataDir: string
  voice: string
  sentenceSilence: number
  noNormalize: boolean
  maxChars: number
}

export function expandHome(path: string): string {
  if (path === "~") return homedir()
  if (path.startsWith("~/")) return join(homedir(), path.slice(2))
  return path
}

function numberOption(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

export function resolvePiperOptions(input: PiperOptions = {}): ResolvedPiperOptions {
  return {
    python: expandHome(input.python || "~/.piper-env/bin/python"),
    dataDir: expandHome(input.dataDir || "~/.piper-env/voices"),
    voice: input.voice || "en_US-lessac-medium",
    sentenceSilence: numberOption(input.sentenceSilence, 0, 0, 10),
    noNormalize: input.noNormalize === true,
    maxChars: numberOption(input.maxChars, 6000, 200, 50000),
  }
}

export function piperArgs(options: ResolvedPiperOptions, text: string): string[] {
  const args = ["-m", "piper", "--data-dir", options.dataDir, "-m", options.voice]
  if (options.sentenceSilence > 0) {
    args.push("--sentence-silence", String(options.sentenceSilence))
  }
  if (options.noNormalize) args.push("--no-normalize")
  args.push("--", text)
  return args
}

