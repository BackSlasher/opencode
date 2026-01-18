import z from "zod"
import { Tool } from "./tool"
import { BackgroundProcess } from "../session/background"

export const BackgroundTool = Tool.define("background", async () => ({
  description: `Manage background bash processes. Background processes continue running while you work on other tasks.

Available actions:
- list: Show all background processes for this session
- read: Get the current output of a background process
- kill: Terminate a background process
- wait: Block until a background process completes (returns exit code and full output)

Use this to check on long-running builds, tests, or servers that were started with background: true.`,
  parameters: z.object({
    action: z.enum(["list", "read", "kill", "wait"]).describe("The action to perform"),
    pid: z.number().describe("The process ID (required for read/kill/wait actions)").optional(),
  }),
  async execute(params, ctx) {
    switch (params.action) {
      case "list": {
        const processes = BackgroundProcess.list(ctx.sessionID)
        if (processes.length === 0) {
          return {
            title: "Background processes",
            metadata: {},
            output: "No background processes running.",
          }
        }

        const formatted = processes
          .map((p) => {
            const uptime = Math.floor((Date.now() - p.startTime) / 1000)
            return `PID: ${p.pid}\nCommand: ${p.command}\nUptime: ${uptime}s\n`
          })
          .join("\n")

        return {
          title: "Background processes",
          metadata: {},
          output: `${processes.length} background process(es) running:\n\n${formatted}`,
        }
      }

      case "read": {
        if (!params.pid) {
          throw new Error("pid parameter is required for read action")
        }

        const process = BackgroundProcess.get(params.pid)
        if (!process) {
          throw new Error(`Background process ${params.pid} not found`)
        }

        if (process.sessionID !== ctx.sessionID) {
          throw new Error(`Background process ${params.pid} belongs to a different session`)
        }

        const output = process.read()
        return {
          title: `Output from PID ${params.pid}`,
          metadata: {},
          output: output || "(no output yet)",
        }
      }

      case "kill": {
        if (!params.pid) {
          throw new Error("pid parameter is required for kill action")
        }

        const process = BackgroundProcess.get(params.pid)
        if (!process) {
          throw new Error(`Background process ${params.pid} not found`)
        }

        if (process.sessionID !== ctx.sessionID) {
          throw new Error(`Background process ${params.pid} belongs to a different session`)
        }

        await BackgroundProcess.kill(params.pid)
        return {
          title: `Killed PID ${params.pid}`,
          metadata: {},
          output: `Successfully terminated background process ${params.pid}`,
        }
      }

      case "wait": {
        if (!params.pid) {
          throw new Error("pid parameter is required for wait action")
        }

        const process = BackgroundProcess.get(params.pid)
        if (!process) {
          throw new Error(`Background process ${params.pid} not found`)
        }

        if (process.sessionID !== ctx.sessionID) {
          throw new Error(`Background process ${params.pid} belongs to a different session`)
        }

        const result = await BackgroundProcess.wait(params.pid)
        return {
          title: `Process ${params.pid} completed`,
          metadata: {},
          output: `Process completed with exit code ${result.exitCode}\n\nOutput:\n${result.output}`,
        }
      }

      default:
        throw new Error(`Unknown action: ${params.action}`)
    }
  },
}))
