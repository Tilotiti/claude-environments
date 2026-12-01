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
