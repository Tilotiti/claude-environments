// Pure text helpers: no `$`, so the tests run them on fixtures.

/** The KEY=value lines of a dotenv file. */
export const parseEnv = (text: string): Record<string, string> => {
  const vars: Record<string, string> = {}

  for (const line of text.split('\n')) {
    const [, name, rest] = /^\s*(?:export\s+)?([A-Za-z_]\w*)=(.*)$/.exec(line) ?? []
    if (name === undefined || rest === undefined) continue
    const quoted = /^(["'])(.*)\1/.exec(rest.trim())
    vars[name] = quoted?.[2] ?? rest.replace(/\s+#.*$/, '').trim()
  }

  return vars
}

const LOCAL_HOST = /^https:\/\/[^/:]+\.(?:wip|localhost|test|local)(?:[:/]|$)/

/**
 * The address a project's bin/server announces: outside comments, its first
 * https address built from a shell variable (replaced from `vars`) or written
 * out on a local domain. Any other literal is someone else's site (an install
 * hint, a doc link). Null when it names none, or only ones with a variable
 * `vars` lacks.
 */
export const announcedUrl = (
  script: string,
  vars: Record<string, string>,
): string | null => {
  // A script's own fallback (`DOMAIN="${DOMAIN:-site.wip}"`) holds where no env file sets the variable.
  const known = { ...vars }
  for (const [, name, fallback] of script.matchAll(/^\s*(\w+)="?\$\{\1:-([^}]*)\}/gm)) {
    if (name !== undefined && fallback !== undefined) known[name] ??= fallback
  }

  for (const line of script.split('\n')) {
    if (/^\s*#/.test(line)) continue
    const raw = /https:\/\/[^\s"'`]+/.exec(line)?.[0].replace(/[).,:;]+$/, '')
    if (raw === undefined || raw.includes('127.0.0.1')) continue
    if (!raw.includes('$') && !LOCAL_HOST.test(raw)) continue

    let isKnown = true
    const url = raw.replace(
      /\$\{(\w+)(?::-([^}]*))?\}|\$(\w+)/g,
      (_, braced?: string, fallback?: string, bare?: string) => {
        const value = known[braced ?? bare ?? ''] ?? fallback
        isKnown &&= value !== undefined

        return value ?? ''
      },
    )

    if (isKnown) return url
  }

  return null
}

/** The address `symfony server:status` prints while a server runs, else null. */
export const listening = (status: string): string | null =>
  /https?:\/\/127\.0\.0\.1:\d+/.exec(status)?.[0] ?? null

/** The address a `php -S host:port` command line serves, in plain http; null for any other command. */
export const phpServer = (command: string): string | null => {
  const [, host, port] = /(?:^|\/)php[\d.]*\s(?:.*\s)?-S\s*([^\s:]+|\[[^\]]+\]):(\d+)/.exec(command) ?? []
  if (host === undefined || port === undefined) return null

  return `http://${['0.0.0.0', 'localhost', '[::]'].includes(host) ? '127.0.0.1' : host}:${port}`
}

/**
 * The address to open: the announced one, on the port and scheme the server
 * really listens on when it names a port (a `php -S` server speaks http); the
 * server's own address when none is announced.
 */
export const siteUrl = (announced: string | null, direct: string): string => {
  try {
    const url = new URL(announced ?? direct)
    if (url.port !== '') {
      const real = new URL(direct)
      url.protocol = real.protocol
      url.port = real.port
    }

    return url.href
  } catch {
    return direct
  }
}
