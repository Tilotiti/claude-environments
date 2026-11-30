// Pure reader of the project's logs.
import type { LogError } from '../types'

const DAY = 24 * 60 * 60_000
const HOUR = 60 * 60_000

// Monolog in files, the console logger of the workers, and PHP itself.
const ERROR = /\.(?:ERROR|CRITICAL|ALERT|EMERGENCY):|\b(?:ERROR|CRITICAL)\s+\[|\[(?:error|critical)\]|PHP Fatal error/

/** The errors of the last day in `text`: how many in the last hour, and the latest five. */
export function errorsIn(logs: { source: string; text: string }[], now: number) {
  const found: (LogError & { time: number | null })[] = []
  for (const { source, text } of logs) {
    for (const line of text.split('\n')) {
      if (!ERROR.test(line)) continue
      const stamp = /^\[(\d{4}-\d\d-\d\dT[^\]]+)\]/.exec(line)?.[1] ?? null
      const time = stamp ? Date.parse(stamp) : null
      if (time !== null && now - time > DAY) continue
      const body = line.replace(/^\[[^\]]+\]\s*/, '').slice(0, 600)
      found.push({ at: stamp, time, source, text: body })
    }
  }
  // Undated lines (PHP itself) sit at the end of their file: keep them last.
  found.sort((a, b) => (a.time ?? now) - (b.time ?? now))

  return {
    recent: found.filter(one => one.time !== null && now - one.time <= HOUR).length,
    last: found.slice(-5).reverse().map(({ at, source, text }) => ({ at, source, text })),
  }
}

const REMOTE = /at=error|Error R\d+|State changed from \w+ to crashed|PHP (?:Fatal|Parse) error|\.(?:ERROR|CRITICAL|ALERT|EMERGENCY):|\[(?:error|critical)\]/

/** The message of an error line of `heroku logs`, JSON or plain; null for any other line. */
function errorOf(body: string): string | null {
  if (body.startsWith('{')) {
    try {
      const line = JSON.parse(body) as { level_name?: string; channel?: string; message?: string }
      // The context stays out: it holds the data of the request.
      return ['ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY'].includes(line.level_name ?? '')
        ? `${line.channel}: ${line.message}`
        : null
    } catch {}
  }

  return REMOTE.test(body) ? body : null
}

/** The errors of a `heroku logs` output: how many, and the latest five. */
export function remoteErrorsIn(text: string) {
  // Heroku calls any exit of a dyno a crash, a worker's planned restart too.
  const exits = new Map<string, string>()
  const found = text.split('\n').flatMap(line => {
    const [, at, source, body] = /^(\d{4}-\S+) \w+\[([^\]]+)\]: (.*)$/.exec(line) ?? []
    const status = /^Process exited with status (\d+)/.exec(body ?? '')?.[1]
    if (status !== undefined) exits.set(source!, status)
    const isRestart = body?.endsWith('to crashed') && exits.get(source!) === '0'
    const message = body === undefined || isRestart ? null : errorOf(body)

    return message === null ? [] : [{ at: at!, source: source!, text: message.slice(0, 600) }]
  })

  return { count: found.length, last: found.slice(-5).reverse() }
}
