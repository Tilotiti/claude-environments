import type { App, Card, Check, Deploy, Main, Stage, Verdict } from '../types'

export const STAGES: Stage[] = ['review', 'development', 'staging', 'production']

export type Release = {
  id: string
  version: number
  status: string
  current: boolean
  created_at: string
  slug: { id: string } | null
}

export type Build = {
  id: string
  status: string
  created_at: string
  source_blob?: { version: string | null }
}

export type TestRun = { number: number; status: string; commit_sha: string }

/** `owner/name`, lower case, from a git remote URL (ssh or https). */
export function repoSlug(remote: string | null): string | null {
  const found = remote?.trim().match(/github\.com[:/]+([^/]+\/[^/]+?)(?:\.git)?\/?$/i)

  return found?.[1]?.toLowerCase() ?? null
}

/** `releases` newest first, `build` the newest one. */
export function deployState(releases: Release[], build: Build | undefined): Deploy {
  const latest = releases[0]
  const current = releases.find(one => one.current)
  if (build?.status === 'pending') return 'building'
  if (latest?.status === 'pending') return 'releasing'
  if (latest?.status === 'failed') return 'failed'
  if (build?.status === 'failed' && (!current || build.created_at > current.created_at))
    return 'failed'

  return current ? 'ok' : 'none'
}

export function checkOf(runs: TestRun[], commit: string | null): Check | null {
  const run = runs
    .filter(one => one.commit_sha === commit)
    .sort((a, b) => b.number - a.number)[0]
  if (!run) return null
  const state =
    run.status === 'succeeded'
      ? 'ok'
      : ['failed', 'errored', 'cancelled'].includes(run.status)
        ? 'failed'
        : 'running'

  return { state, number: run.number }
}

export const isMoving = (app: App) =>
  app.deploy === 'building' || app.deploy === 'releasing'

export const hasCrashed = (card: Card) => card.dynos.some(one => one.crashed > 0)

export type Step = 'ok' | 'running' | 'failed' | 'waiting'

/** Where `commit` stands on its app; null once a newer deployment replaced it. */
export function stepsOf(card: Card, commit: string): { build: Step; release: Step } | null {
  if (card.commit === commit) return { build: 'ok', release: 'ok' }
  if (card.build?.commit !== commit) return null
  if (card.build.status === 'pending') return { build: 'running', release: 'waiting' }
  if (card.build.status === 'failed') return { build: 'failed', release: 'waiting' }
  const release =
    card.deploy === 'failed' ? 'failed' : card.deploy === 'releasing' ? 'running' : 'waiting'

  return { build: 'ok', release }
}

export const plural = (count: number, one: string, many: string) =>
  `${count} ${count > 1 ? many : one}`

/** The apps of the next stage `source` can be promoted to now. */
export function targetsOf(source: App, apps: App[]): App[] {
  if (source.stage !== 'development' && source.stage !== 'staging') return []
  // A moving source still holds its current release: the verdict warns, the person decides.
  if (!source.releaseId || !source.commit) return []
  const next = STAGES.slice(STAGES.indexOf(source.stage) + 1).find(stage =>
    apps.some(app => app.stage === stage),
  )

  return apps.filter(
    app => app.stage === next && app.commit !== source.commit && !isMoving(app),
  )
}

export const short = (commit: string | null | undefined) => commit?.slice(0, 7) ?? '—'

/**
 * Whether `card` can be promoted without a second thought; null where the
 * question does not arise. Main feeds the first stage alone.
 */
export function gateOf(card: Card, cards: Card[], main: Main | null): Verdict | null {
  if (card.stage !== 'development' && card.stage !== 'staging') return null
  const verdict = (state: Verdict['state'], text: string) => ({ state, text })
  if (isMoving(card))
    return verdict('waiting', `Wait: ${card.deploy === 'building' ? 'build' : 'release'} in progress`)
  if (STAGES.slice(1).find(stage => cards.some(one => one.stage === stage)) !== card.stage) return null
  if (card.deploy === 'failed') return verdict('failed', 'Deploy failed')
  if (hasCrashed(card))
    return verdict('failed', `${card.dynos.filter(one => one.crashed).map(one => one.type).join(', ')} crashed`)
  if (!main) return verdict('unknown', 'CI unknown')
  if (main.ci === 'failed') return verdict('failed', `main CI failed on ${short(main.commit)}`)
  if (main.ci === 'running') return verdict('waiting', 'Wait: main CI running')
  if (main.ci === null) return verdict('unknown', `CI unknown on ${short(main.commit)}`)
  if (main.commit !== card.commit)
    return verdict('waiting', `Wait: ${short(main.commit)} not deployed yet`)

  return verdict('ready', 'Ready for production · CI passed')
}

/** The app whose code `app` receives by promotion. */
export function feederOf(app: App, apps: App[]): App | null {
  if (app.stage !== 'staging' && app.stage !== 'production') return null
  const before = STAGES.slice(1, STAGES.indexOf(app.stage)).reverse()
  for (const stage of before) {
    const found = apps.find(one => one.stage === stage)
    if (found) return found
  }

  return null
}

export function ago(iso: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`

  return `${Math.round(minutes / 1440)} d ago`
}
