// Pure readers of what git and Docker print: the tests run them on samples.
import type { Local, Service } from '../types'

/** `git status --porcelain=v2 --branch`. */
export function parseStatus(text: string) {
  const lines = text.split('\n')
  const header = (name: string) =>
    lines.find(line => line.startsWith(`# ${name} `))?.slice(name.length + 3) ?? ''

  return {
    branch: header('branch.head'),
    head: header('branch.oid'),
    changed: lines.filter(line => /^[12u?] /.test(line)).length,
  }
}

/** `docker compose ps -a --format json`: one object a line, or an array on older releases. */
export function parseServices(text: string): Service[] {
  const trimmed = text.trim()
  if (!trimmed) return []
  type Row = { Service: string; State: string; Health?: string }
  const rows: Row[] = trimmed.startsWith('[')
    ? JSON.parse(trimmed)
    : trimmed.split('\n').map(line => JSON.parse(line))

  return rows
    .map(row => ({ name: row.Service, isUp: row.State === 'running' && row.Health !== 'unhealthy' }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The queues of the PHP processes in a `pgrep -lf messenger:consume` output. */
export function parseConsumers(text: string) {
  return text.split('\n').flatMap(line => {
    // The Symfony CLI and shells wrapping PHP match too: the program must be PHP.
    const found = /^(\d+)\s+(?:\S*\/)?php[\d.]*\s.*messenger:consume\s+(.*)$/.exec(line)
    if (!found) return []

    return [{ pid: found[1]!, queues: found[2]!.split(/\s+/).filter(word => word && !word.startsWith('-')) }]
  })
}

/** Whether a Messenger config queues messages: with `sync://` alone, no worker is expected. */
export const usesQueue = (yaml: string) =>
  yaml
    .split('\n')
    // The failure transport is read by hand, if ever.
    .some(
      line =>
        !/^\s*(#|failed|failure_transport)/.test(line) &&
        /%env\(|\b(amqps?|rediss?|doctrine|sqs|beanstalkd):\/\//.test(line),
    )

/** The Docker services and workers the site still lacks. */
export function missingOf(local: Local): string[] {
  if (!local) return []
  const { services, workers } = local

  return [
    ...(services === 'off' ? ['Docker is off'] : []),
    ...(Array.isArray(services) ? services.filter(one => !one.isUp).map(one => `${one.name} stopped`) : []),
    ...(workers && workers.count === 0 ? ['No worker'] : []),
  ]
}

/** What keeps the running site from working; empty while it is stopped. */
export function problemsOf(local: Local): string[] {
  if (local?.site?.state !== 'running') return []
  const { errors } = local

  return [
    ...missingOf(local),
    ...(errors.recent > 0 ? [`${errors.recent} ${errors.recent > 1 ? 'errors' : 'error'} in the last hour`] : []),
  ]
}
