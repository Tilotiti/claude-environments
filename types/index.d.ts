export type Stage = 'review' | 'development' | 'staging' | 'production'

export type Deploy = 'ok' | 'building' | 'releasing' | 'failed' | 'none'

export type Check = { state: 'ok' | 'failed' | 'running'; number: number }

/** What `head` brings that `base` lacks, and what `base` has that `head` lacks. */
export type Gap = { ahead: number; missing: number; titles: string[] }

export type App = {
  id: string
  name: string
  url: string
  stage: Stage
  releaseId: string | null
  version: number | null
  commit: string | null
  deployedAt: string | null
  deploy: Deploy
  /** The newest build, which may not be released yet. */
  build: { id: string; commit: string | null; status: string; at: string } | null
}

export type Card = App & {
  ci: Check | null
  /** The CI of the newest build's commit. */
  buildCi: Check | null
  /** From this app to the app that feeds it; null when they match or unknown. */
  behind: Gap | null
  /** Ids of the apps this one can be promoted to now. */
  targets: string[]
  /** The process types the app runs, empty where Heroku does not say. */
  dynos: Dyno[]
}

export type Dyno = { type: string; up: number; wanted: number; crashed: number }

/** The errors of one app's logs, read when the person asks. */
export type AppErrors = { state: 'loading' | 'done' | 'failed'; count: number; last: LogError[]; note: string | null }

/** The Heroku review app of a pull request; `card` is null until its app answers. */
export type Review = {
  pr: number
  status: 'pending' | 'creating' | 'created' | 'deleting' | 'deleted' | 'errored'
  card: Card | null
}

/** The head of the default branch on GitHub, with the verdict of its checks. */
export type Main = { commit: string; ci: Check['state'] | null }

/** Whether the code of the first stage can go to the next one, and why. */
export type Verdict = { state: 'ready' | 'waiting' | 'failed' | 'unknown'; text: string }

export type View = { cards: Card[]; main: Main | null; at: number }

export type Target = { id: string; name: string; picked: boolean; missing: number }

export type Confirm = {
  sourceId: string
  source: string
  releaseId: string
  commit: string
  targets: Target[]
  titles: string[]
  /** Why this promotion is a forced one; empty when the source is ready. */
  warnings: string[]
  error: string | null
}

export type Promotion = {
  id: string
  targets: { id: string; name: string }[]
  state: 'pending' | 'succeeded' | 'failed'
  error: string | null
}

export type Git = { branch: string; head: string; unpushed: number; changed: number }

export type Service = { name: string; isUp: boolean }

/** This computer's side of the project; null where there is neither a Symfony site nor a pipeline. */
export type Local = {
  folder: string
  /** Null outside a Symfony project. */
  site: { state: 'running'; url: string } | { state: 'stopped' } | null
  git: Git | null
  /** Null without a Compose file; 'off' when Docker does not answer. */
  services: Service[] | 'off' | null
  /** Null where the project has no Messenger. */
  workers: { count: number; queues: string[] } | null
  /** The errors the logs hold: how many in the last hour, and the latest ones. */
  errors: { recent: number; last: LogError[] }
} | null

export type LogError = { at: string | null; source: string; text: string }

/** What the person asked of the local server, until it shows. */
export type ServerAction = { pending: 'starting' | 'stopping' | null; since: number; note: string | null }

export type PullRequest = {
  number: number
  title: string
  url: string
  state: 'open' | 'draft' | 'merged' | 'closed'
  ci: 'ok' | 'running' | 'failed' | null
}

export type Pipeline = { id: string; name: string; repo: string }

declare module 'claude-code' {
  interface PluginState {
    environments: {
      local: Shaped<Local>
      appErrors: Shaped<Record<string, AppErrors>>
      /** When Claude last merged a pull request, until its build shows. */
      mergedAt: Shaped<number | null>
      server: Shaped<ServerAction>
      /** The numbers of the pull requests this session works on. */
      tracked: Shaped<number[]>
      /** Those among them still open. */
      pulls: Shaped<PullRequest[]>
      reviews: Shaped<Review[]>
      pipeline: Shaped<Pipeline | null>
      view: Shaped<View | null>
      confirm: Shaped<Confirm | null>
      promotion: Shaped<Promotion | null>
      note: Shaped<string | null>
    }
  }
}
