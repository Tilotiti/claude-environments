export type Git = { branch: string; head: string; unpushed: number; changed: number }

export type Service = { name: string; isUp: boolean }

export type LogError = { at: string | null; source: string; text: string }

/** Another folder, or process, listening on the port of this one's server. */
export type Holder = { port: string; path: string | null; name: string }

/** This computer's side of the project; null outside a Symfony project. */
export type Local = {
  folder: string
  site: { state: 'running'; url: string } | { state: 'stopped' }
  git: Git | null
  /** Null without a Compose file; 'off' when Docker does not answer. */
  services: Service[] | 'off' | null
  /** Null where the project has no Messenger. */
  workers: { count: number; queues: string[] } | null
  /** The errors the logs hold: how many in the last hour, and the latest ones. */
  errors: { recent: number; last: LogError[] }
  /** Read while this server is stopped. */
  holder: Holder | null
} | null

/** What the person asked of the local server, until it shows. */
export type ServerAction = { pending: 'starting' | 'stopping' | null; since: number; note: string | null }

declare module 'claude-code' {
  interface PluginState {
    'local-server': {
      local: Shaped<Local>
      server: Shaped<ServerAction>
      /** The server the person is about to stop, until they confirm. */
      taking: Shaped<Holder | null>
    }
  }
}
