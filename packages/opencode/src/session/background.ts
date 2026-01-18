import { Instance } from "../project/instance"
import type { ChildProcess } from "child_process"
import { Shell } from "../shell/shell"
import { Bus } from "../bus"
import { BackgroundProcessCompleted } from "../bus/bus-event"
import { Log } from "../util/log"

const log = Log.create({ service: "background-process" })

export namespace BackgroundProcess {
  export type Info = {
    pid: number
    command: string
    sessionID: string
    startTime: number
    output: string
    kill: () => Promise<void>
    read: () => string
    wait: () => Promise<{ exitCode: number; output: string }>
  }

  export type CurrentExecution = {
    kill: () => Promise<void>
    background: () => void
  }

  const registry = Instance.state(() => new Map<number, Info>())
  const current = Instance.state(() => new Map<string, CurrentExecution>())

  export function setCurrent(sessionID: string, execution: CurrentExecution | undefined) {
    if (execution === undefined) {
      current().delete(sessionID)
    } else {
      current().set(sessionID, execution)
    }
  }

  export function getCurrent(sessionID: string): CurrentExecution | undefined {
    return current().get(sessionID)
  }

  export function register(proc: ChildProcess, meta: { command: string; sessionID: string }) {
    let output = ""

    proc.stdout?.on("data", (chunk) => {
      output += chunk.toString()
    })
    proc.stderr?.on("data", (chunk) => {
      output += chunk.toString()
    })

    let exitResolve: ((value: { exitCode: number; output: string }) => void) | undefined
    const waitPromise = new Promise<{ exitCode: number; output: string }>((resolve) => {
      exitResolve = resolve
    })

    const info: Info = {
      pid: proc.pid!,
      command: meta.command,
      sessionID: meta.sessionID,
      startTime: Date.now(),
      output,
      kill: () => Shell.killTree(proc, { exited: () => proc.exitCode !== null }),
      read: () => output,
      wait: () => waitPromise,
    }

    registry().set(proc.pid!, info)
    log.info("registered background process", { pid: proc.pid, command: meta.command })

    proc.once("exit", (code) => {
      log.info("background process exited", { pid: proc.pid, code })
      registry().delete(proc.pid!)

      Bus.publish(BackgroundProcessCompleted, {
        sessionID: meta.sessionID,
        pid: proc.pid!,
        exitCode: code ?? -1,
        output,
      })

      if (exitResolve) {
        exitResolve({ exitCode: code ?? -1, output })
      }
    })

    return info
  }

  export function list(sessionID?: string): Info[] {
    const all = Array.from(registry().values())
    if (sessionID) {
      return all.filter((p) => p.sessionID === sessionID)
    }
    return all
  }

  export function get(pid: number): Info | undefined {
    return registry().get(pid)
  }

  export async function kill(pid: number): Promise<void> {
    const info = registry().get(pid)
    if (!info) {
      throw new Error(`Background process ${pid} not found`)
    }
    await info.kill()
  }

  export async function wait(pid: number): Promise<{ exitCode: number; output: string }> {
    const info = registry().get(pid)
    if (!info) {
      throw new Error(`Background process ${pid} not found`)
    }
    return info.wait()
  }
}
