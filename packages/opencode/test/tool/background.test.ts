import { describe, expect, test, beforeEach } from "bun:test"
import path from "path"
import { BashTool } from "../../src/tool/bash"
import { BackgroundTool } from "../../src/tool/background"
import { Instance } from "../../src/project/instance"
import { BackgroundProcess } from "../../src/session/background"

const ctx = {
  sessionID: "test-session",
  messageID: "",
  callID: "",
  agent: "build",
  abort: AbortSignal.any([]),
  metadata: () => {},
  ask: async () => {},
}

const projectRoot = path.join(__dirname, "../..")

describe("tool.bash background", () => {
  test("background parameter starts process immediately in background", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()
        const result = await bash.execute(
          {
            command: "sleep 0.5 && echo 'done'",
            description: "Sleep test",
            background: true,
          },
          ctx,
        )

        // Should return immediately with background metadata
        expect(result.metadata.backgrounded).toBe(true)
        expect(result.metadata.pid).toBeGreaterThan(0)
        expect(result.output).toContain("Started in background")
        expect(result.output).toContain("PID:")

        const pid = result.metadata.pid!
        expect(pid).toBeGreaterThan(0)

        // Process should be registered
        const processes = BackgroundProcess.list(ctx.sessionID)
        expect(processes.length).toBe(1)
        expect(processes[0].pid).toBe(pid)
        expect(processes[0].command).toContain("sleep")

        // Cleanup
        await BackgroundProcess.kill(pid)
      },
    })
  })

  test("background process continues running after tool returns", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()
        const result = await bash.execute(
          {
            command: "sleep 0.2 && echo 'completed'",
            description: "Test background completion",
            background: true,
          },
          ctx,
        )

        const pid = result.metadata.pid!

        // Wait for process to complete
        await Bun.sleep(300)

        // Process should have completed and cleaned up
        const process = BackgroundProcess.get(pid)
        expect(process).toBeUndefined() // Auto-cleaned up on exit
      },
    })
  })

  test("background process collects output", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()
        const result = await bash.execute(
          {
            command: "echo 'line1' && sleep 0.1 && echo 'line2'",
            description: "Test output collection",
            background: true,
          },
          ctx,
        )

        const pid = result.metadata.pid!

        // Give it time to produce output
        await Bun.sleep(50)

        // Read output
        const process = BackgroundProcess.get(pid)
        expect(process).toBeDefined()
        const output = process!.read()
        expect(output).toContain("line1")

        // Wait for full completion
        await Bun.sleep(200)

        // Cleanup
        const stillRunning = BackgroundProcess.get(pid)
        if (stillRunning) {
          await BackgroundProcess.kill(pid)
        }
      },
    })
  })

  test("foreground process does not have background metadata", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()
        const result = await bash.execute(
          {
            command: "echo 'test'",
            description: "Normal foreground command",
          },
          ctx,
        )

        expect(result.metadata.backgrounded).toBe(false)
        expect(result.metadata.exit).toBe(0)
      },
    })
  })
})

describe("tool.background management", () => {
  test("list shows processes for the session", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()
        const background = await BackgroundTool.init()

        // Start two background processes
        const result1 = await bash.execute(
          {
            command: "sleep 2",
            description: "Sleep 1",
            background: true,
          },
          ctx,
        )

        const result2 = await bash.execute(
          {
            command: "sleep 2",
            description: "Sleep 2",
            background: true,
          },
          ctx,
        )

        // List processes
        const list = await background.execute({ action: "list" }, ctx)

        expect(list.output).toContain("background process")
        expect(list.output).toContain(String(result1.metadata.pid!))
        expect(list.output).toContain(String(result2.metadata.pid!))

        // Cleanup
        await BackgroundProcess.kill(result1.metadata.pid!)
        await BackgroundProcess.kill(result2.metadata.pid!)
      },
    })
  })

  test("list shows empty when no processes", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const background = await BackgroundTool.init()
        const result = await background.execute({ action: "list" }, ctx)

        expect(result.output).toContain("No background processes")
      },
    })
  })

  test("read returns process output", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()
        const background = await BackgroundTool.init()

        // Start a process that produces output and stays running
        const proc = await bash.execute(
          {
            command: "echo 'test output' && sleep 2",
            description: "Test read",
            background: true,
          },
          ctx,
        )

        // Give it time to produce output
        await Bun.sleep(100)

        // Read output
        const result = await background.execute(
          {
            action: "read",
            pid: proc.metadata.pid!,
          },
          ctx,
        )

        expect(result.output).toContain("test output")

        // Cleanup
        const stillRunning = BackgroundProcess.get(proc.metadata.pid!)
        if (stillRunning) {
          await BackgroundProcess.kill(proc.metadata.pid!)
        }
      },
    })
  })

  test("kill terminates the process", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()
        const background = await BackgroundTool.init()

        // Start a long-running process
        const proc = await bash.execute(
          {
            command: "sleep 10",
            description: "Long sleep",
            background: true,
          },
          ctx,
        )

        const pid = proc.metadata.pid!

        // Verify it's running
        expect(BackgroundProcess.get(pid)).toBeDefined()

        // Kill it
        await background.execute({ action: "kill", pid }, ctx)

        // Give it time to cleanup
        await Bun.sleep(100)

        // Verify it's gone
        expect(BackgroundProcess.get(pid)).toBeUndefined()
      },
    })
  })

  test("wait blocks until process completes", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()
        const background = await BackgroundTool.init()

        // Start a process that will complete
        const proc = await bash.execute(
          {
            command: "echo 'waiting' && sleep 0.2 && echo 'done'",
            description: "Wait test",
            background: true,
          },
          ctx,
        )

        // Wait for it to complete
        const start = Date.now()
        const result = await background.execute(
          {
            action: "wait",
            pid: proc.metadata.pid!,
          },
          ctx,
        )
        const elapsed = Date.now() - start

        // Should have waited at least 200ms
        expect(elapsed).toBeGreaterThanOrEqual(180)

        // Output should contain both messages
        expect(result.output).toContain("waiting")
        expect(result.output).toContain("done")
        expect(result.output).toContain("completed")
      },
    })
  })

  test("throws error for non-existent pid", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const background = await BackgroundTool.init()

        await expect(background.execute({ action: "kill", pid: 999999 }, ctx)).rejects.toThrow("not found")
      },
    })
  })

  test("prevents accessing other session's processes", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()
        const background = await BackgroundTool.init()

        // Start process in session1
        const proc = await bash.execute(
          {
            command: "sleep 2",
            description: "Session isolation test",
            background: true,
          },
          { ...ctx, sessionID: "session1" },
        )

        // Try to access from session2
        await expect(
          background.execute({ action: "read", pid: proc.metadata.pid! }, { ...ctx, sessionID: "session2" }),
        ).rejects.toThrow("different session")

        // Cleanup
        await BackgroundProcess.kill(proc.metadata.pid!)
      },
    })
  })
})

describe("background process registry", () => {
  test("auto-cleans up on process exit", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()

        const result = await bash.execute(
          {
            command: "echo 'quick' && exit 0",
            description: "Quick exit",
            background: true,
          },
          ctx,
        )

        const pid = result.metadata.pid!

        // Initially should exist
        expect(BackgroundProcess.get(pid)).toBeDefined()

        // Wait for process to exit
        await Bun.sleep(100)

        // Should be auto-cleaned
        expect(BackgroundProcess.get(pid)).toBeUndefined()
      },
    })
  })

  test("list filters by session", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()

        // Start processes in different sessions
        const proc1 = await bash.execute(
          {
            command: "sleep 1",
            description: "Session 1 process",
            background: true,
          },
          { ...ctx, sessionID: "session1" },
        )

        const proc2 = await bash.execute(
          {
            command: "sleep 1",
            description: "Session 2 process",
            background: true,
          },
          { ...ctx, sessionID: "session2" },
        )

        // List for session1 should only show proc1
        const session1Procs = BackgroundProcess.list("session1")
        expect(session1Procs.length).toBe(1)
        expect(session1Procs[0].pid).toBe(proc1.metadata.pid!)

        // List for session2 should only show proc2
        const session2Procs = BackgroundProcess.list("session2")
        expect(session2Procs.length).toBe(1)
        expect(session2Procs[0].pid).toBe(proc2.metadata.pid!)

        // Cleanup
        await BackgroundProcess.kill(proc1.metadata.pid!)
        await BackgroundProcess.kill(proc2.metadata.pid!)
      },
    })
  })

  test("kill uses Shell.killTree", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const bash = await BashTool.init()

        // Start a process that spawns children
        const result = await bash.execute(
          {
            command: "sleep 5 & sleep 5 & wait",
            description: "Parent with children",
            background: true,
          },
          ctx,
        )

        const pid = result.metadata.pid!

        // Kill should terminate the whole tree
        await BackgroundProcess.kill(pid)

        // Give it time to cleanup
        await Bun.sleep(100)

        // Should be cleaned up
        expect(BackgroundProcess.get(pid)).toBeUndefined()
      },
    })
  })
})
