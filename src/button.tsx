import type { Accessor } from "solid-js"

type Props = {
  speaking: Accessor<boolean>
  theme: {
    text: {
      base: string
      feedback?: { error?: { base?: string } }
    }
  }
  play: () => void
  stop: () => void
}

/**
 * Speaker control rendered in `session.composer.top`, directly below the
 * conversation. Click to read the newest response, click again to stop.
 */
export function renderSpeakButton(props: Props) {
  const label = () => (props.speaking() ? "■ Stop" : "🔊 Read aloud")
  const color = () =>
    props.speaking()
      ? (props.theme.text.feedback?.error?.base ?? props.theme.text.base)
      : props.theme.text.base

  return (
    <box
      flexDirection="row"
      flexShrink={0}
      paddingLeft={1}
      paddingRight={1}
      onMouseUp={() => (props.speaking() ? props.stop() : props.play())}
    >
      <text fg={color()}>{label()}</text>
    </box>
  )
}
