import { TextAttributes } from "@opentui/core"
import { useTheme } from "../context/theme"
import { useSync } from "@tui/context/sync"
import { For, Show, createMemo } from "solid-js"

export type DialogBackgroundProps = {}

export function DialogBackground(props: DialogBackgroundProps) {
  const { theme } = useTheme()
  const sync = useSync()

  // Get background processes from sync data (will be updated via Bus events)
  const processes = createMemo(() => {
    // For now, show a placeholder since we need to add background processes to sync
    // This will be updated once we wire up the Bus events to sync
    return []
  })

  return (
    <box paddingLeft={2} paddingRight={2} gap={1} paddingBottom={1}>
      <box flexDirection="row" justifyContent="space-between">
        <text fg={theme.text} attributes={TextAttributes.BOLD}>
          Background Processes
        </text>
        <text fg={theme.textMuted}>esc</text>
      </box>

      <box>
        <text fg={theme.textMuted}>No background processes running</text>
        <text fg={theme.textMuted} marginTop={1}>
          Start a process with: bash({"{"}background: true{"}"})
        </text>
        <text fg={theme.textMuted} marginTop={1}>
          Or press Ctrl+B while a bash command is running to background it
        </text>
        <text fg={theme.textMuted} marginTop={2}>
          Use the background tool to manage processes:
        </text>
        <text fg={theme.textMuted}>
          • background({"{"}action: "list"{"}"})
        </text>
        <text fg={theme.textMuted}>
          • background({"{"}action: "read", pid: 12345{"}"})
        </text>
        <text fg={theme.textMuted}>
          • background({"{"}action: "kill", pid: 12345{"}"})
        </text>
      </box>
    </box>
  )
}
