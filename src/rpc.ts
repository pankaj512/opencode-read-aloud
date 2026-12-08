import { Rpc } from "@opencode/plugin/rpc"

const result = {
  type: "object",
  properties: { ok: { type: "boolean" } },
  required: ["ok"],
  additionalProperties: false,
} as const

export const ReadAloudRpc = Rpc.define({
  id: "read-aloud",
  methods: {
    speak: {
      input: {
        type: "object",
        properties: {
          text: { type: "string", maxLength: 50000 },
          maxChars: { type: "number", minimum: 200, maximum: 50000 },
        },
        required: ["text"],
        additionalProperties: false,
      },
      output: result,
    },
    stop: {
      input: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      output: result,
    },
  },
  events: {},
})
