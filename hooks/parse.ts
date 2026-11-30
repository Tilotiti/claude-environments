// Pure readers of what git, Docker and GitHub print: the tests run them on samples.
import type { Local, PullRequest, Service } from '../types'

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

/** One verdict for the checks GitHub lists on a pull request. */
export function ciOf(
  checks: { status?: string; conclusion?: string; state?: string }[],
): PullRequest['ci'] {
  if (checks.length === 0) return null
  // A check run says `conclusion` once `status` is COMPLETED; a status says `state`.
  const results = checks.map(check => check.state ?? (check.status === 'COMPLETED' ? check.conclusion : 'PENDING'))
  if (results.some(one => ['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT'].includes(one ?? ''))) return 'failed'

  return results.some(one => ['PENDING', 'EXPECTED'].includes(one ?? '')) ? 'running' : 'ok'
}

const VERBS = /\bgh\s+pr\s+(create|checkout|view|diff|checks|review|merge|comment|edit|ready)\b([^;&|\n]*)/g

/**
 * The pull requests of `repo` a shell command works on: the number or address a
 * `gh pr` command names, or the address `gh pr create` prints.
 */
export function prNumbersIn(command: string, output: string, repo: string): number[] {
  // Titles and bodies quote other numbers: heredocs and quoted text go first.
  const bare = command
    .replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?^\s*\1\b/gm, '')
    .replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""')
  const urls = (text: string) =>
    [...text.matchAll(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/gi)]
      .filter(found => found[1]!.toLowerCase() === repo)
      .map(found => Number(found[2]))
  const numbers = [...bare.matchAll(VERBS)].flatMap(([, verb, rest = '']) => {
    if (verb === 'create') return urls(output)
    const other = /(?:--repo|-R)[\s=]+(\S+)/.exec(rest)?.[1]
    if (other !== undefined && other.toLowerCase() !== repo) return []
    const words = rest.replace(/(?:--interval|-i|--repo|-R|--match-head-commit)[\s=]+\S+/g, '').split(/\s+/)
    const number = words.map(word => /^#?(\d+)$/.exec(word)?.[1]).find(Boolean)

    return number ? [Number(number)] : urls(rest)
  })

  return [...new Set(numbers)]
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
