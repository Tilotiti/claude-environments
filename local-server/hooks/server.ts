// Starting and stopping the local server of the session's folder.
import type { EngineInterface } from 'claude-code'

import type { Holder } from '../types'
import { envOf, pgrep, worksIn } from './local'
import { sh } from './shell'

const TERMINAL = 'mcp__terminal__run_in_terminal'
// A shell running the script itself, not a command that merely names it.
const SCRIPT = /^(\d+)\s+(?:\S*\/)?(?:ba|z)?sh\s+(?:\S*\/)?bin\/server(?:\s|$)/

/** Who else listens on the port of `cwd`'s server; null when it is free for it. */
export async function holderOf($: EngineInterface, port: string, cwd: string): Promise<Holder | null> {
  const held = await $.process.run(['lsof', '-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'])
  const pid = held.stdout.split('\n')[0]
  if (!pid || (await worksIn($, pid, cwd))) return null
  const where = await $.process.run(['lsof', '-a', '-p', pid, '-d', 'cwd', '-Fn'])
  const path = where.stdout.split('\n').find(line => line.startsWith('n'))?.slice(1) ?? null

  return { port, path, name: path?.split('/').at(-1) || `process ${pid}` }
}

/** Wakes Docker Desktop for a script that needs it. Returns why it did not, or null. */
async function wakeDocker($: EngineInterface, cwd: string) {
  const script = await $.fs.read(`${cwd}/bin/server`).catch(() => '')
  if (!/\bdocker\b/.test(script)) return null
  const isUp = await sh($, 'docker', ['info'], undefined, 10_000).then(
    () => true,
    () => false,
  )
  if (isUp) return null
  try {
    // Returns once the engine answers.
    await sh($, 'docker', ['desktop', 'start', '--timeout', '120'], undefined, 130_000)

    return null
  } catch (error) {
    return `Docker does not start: ${(error as Error).message}`
  }
}

/**
 * Starts the project's `bin/server` where the person sees it and stops it with
 * Ctrl+C. Returns why nothing started, or null.
 */
export async function startServer($: EngineInterface, cwd: string): Promise<string | null> {
  if (!(await $.fs.exists(`${cwd}/bin/server`))) {
    await sh($, 'symfony', ['server:start', '-d', `--dir=${cwd}`])

    return null
  }
  const port = (await envOf($, cwd)).SERVER_PORT
  const holder = port ? await holderOf($, port, cwd) : null
  if (holder) return `Port ${holder.port} is held by ${holder.name}. Stop that server first.`

  const asleep = await wakeDocker($, cwd)
  if (asleep) return asleep

  const folder = cwd.split('/').at(-1)
  if ((await $.tool.list()).some(tool => tool.name === TERMINAL)) {
    // The app asks the person where its permission mode says so: a refusal ends here.
    const ran = await $.tool.call({
      tool: TERMINAL,
      command: 'bin/server',
      cwd,
      title: `server ${folder}`,
    })

    return ran.deny !== undefined || ran.isError
      ? `The terminal did not run bin/server: ${ran.deny ?? ran.text ?? 'error'}`
      : null
  }
  await sh($, 'open', ['-a', 'Terminal', `${cwd}/bin/server`])

  return null
}

/** Ends `bin/server` and its children, else the web server alone. */
export async function stopServer($: EngineInterface, cwd: string) {
  const roots: string[] = []
  for (const line of (await pgrep($, 'bin/server')).split('\n')) {
    const pid = SCRIPT.exec(line)?.[1]
    if (pid && (await worksIn($, pid, cwd))) roots.push(pid)
  }
  if (roots.length === 0) {
    await sh($, 'symfony', ['server:stop', `--dir=${cwd}`])
    for (const line of (await pgrep($, 'php .*-S ')).split('\n')) {
      const pid = /^(\d+)\s/.exec(line)?.[1]
      if (pid && (await worksIn($, pid, cwd))) await $.process.run(['kill', '-TERM', pid])
    }

    return
  }
  // The script's own trap cleans up once its children are gone, as on Ctrl+C.
  // Its process group is left alone: it may hold the shell that started it.
  const table = (await $.process.run(['ps', '-axo', 'pid=,ppid='])).stdout
  const pairs = table.split('\n').map(line => line.trim().split(/\s+/))
  const tree = new Set(roots)
  for (let size = 0; size !== tree.size; ) {
    size = tree.size
    for (const [pid, parent] of pairs) if (pid && parent && tree.has(parent)) tree.add(pid)
  }
  await $.process.run(['kill', '-TERM', ...tree])
}

/**
 * Stops the server of the folder that holds the port, then starts this one. It
 * ends that folder's server alone: whatever else holds the port stays.
 */
export async function takeOver($: EngineInterface, holder: Holder, cwd: string): Promise<string | null> {
  if (holder.path) await stopServer($, holder.path)
  // The other script cleans up behind itself before it lets the port go.
  for (let attempt = 0; attempt < 30; attempt++) {
    if (!(await holderOf($, holder.port, cwd))) return startServer($, cwd)
    await $.clock.sleep(1000)
  }

  return `Port ${holder.port} is still held by ${holder.name}.`
}
