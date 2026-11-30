// What the mod reads from this computer.
import type { EngineInterface } from 'claude-code'

import type { Git, Local, PullRequest } from '../types'
import { errorsIn } from './logs'
import { ciOf, parseConsumers, parseServices, parseStatus, usesQueue } from './parse'
import { sh } from './shell'
import { announcedUrl, listening, parseEnv, phpServer, siteUrl } from './site'

// Later files win, as in the projects' bin/server.
const ENV_FILES = ['.env', '.env.local', '.env.dev', '.env.dev.local']
const COMPOSE_FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml']
// The app may start the session without Homebrew on its PATH.
const SYMFONY = ['symfony', '/opt/homebrew/bin/symfony', '/usr/local/bin/symfony']

type Stack = Pick<NonNullable<Local>, 'services' | 'workers' | 'errors'>

/** The project's dotenv values, as `bin/server` reads them. */
export async function envOf($: EngineInterface, cwd: string) {
  const vars: Record<string, string> = {}
  for (const file of ENV_FILES) {
    Object.assign(vars, parseEnv(await $.fs.read(`${cwd}/${file}`).catch(() => '')))
  }

  return vars
}

/** The last errors of the development log and of the workers' log. */
async function findErrors($: EngineInterface, cwd: string) {
  const logs = []
  for (const [source, file] of [['app', 'dev.log'], ['worker', 'messenger.log']] as const) {
    const path = `${cwd}/var/log/${file}`
    if (!(await $.fs.exists(path))) continue
    // `tail`, not `$.fs.read`: a development log reaches hundreds of megabytes.
    const ran = await $.process.run(['tail', '-n', '2000', path]).catch(() => undefined)
    logs.push({ source, text: ran?.stdout ?? '' })
  }

  return errorsIn(logs, await $.clock.now())
}

/** The Symfony CLI's status for the folder, or '' where no CLI answers. */
async function serverStatus($: EngineInterface, cwd: string) {
  for (const cli of SYMFONY) {
    const ran = await $.process
      .run([cli, 'server:status', `--dir=${cwd}`], { timeoutMs: 5000 })
      .catch(() => undefined)
    if (ran !== undefined) return ran.stdout
  }

  return ''
}

/** Whether the process `pid` works in `cwd`. */
export async function worksIn($: EngineInterface, pid: string, cwd: string) {
  const lsof = await $.process
    .run(['lsof', '-a', '-p', pid, '-d', 'cwd', '-Fn'], { timeoutMs: 5000 })
    .catch(() => undefined)

  return lsof?.stdout.split('\n').includes(`n${cwd}`) ?? false
}

export async function pgrep($: EngineInterface, pattern: string) {
  const ran = await $.process.run(['pgrep', '-lf', pattern], { timeoutMs: 5000 }).catch(() => undefined)

  return ran?.stdout ?? ''
}

/**
 * The address of a `php -S` server whose working folder is the session's: the
 * sessions serve a test database that way, on a port of their own, and the
 * Symfony CLI does not know those servers.
 */
async function phpServerIn($: EngineInterface, cwd: string): Promise<string | null> {
  for (const line of (await pgrep($, 'php')).split('\n')) {
    const [, pid, command] = /^(\d+)\s+(.*)$/.exec(line) ?? []
    const direct = command === undefined ? null : phpServer(command)
    if (pid !== undefined && direct !== null && (await worksIn($, pid, cwd))) return direct
  }

  return null
}

/**
 * The site served from the session's own folder, a worktree included: the
 * Symfony CLI tracks its servers by folder, so another checkout's server on the
 * same port is never taken for this one. Null outside a Symfony project.
 */
export async function findSite($: EngineInterface, cwd: string): Promise<NonNullable<Local>['site']> {
  const isSymfony =
    (await $.fs.exists(`${cwd}/bin/console`)) && (await $.fs.exists(`${cwd}/config/bundles.php`))
  if (!isSymfony) return null

  const direct = listening(await serverStatus($, cwd)) ?? (await phpServerIn($, cwd))
  if (direct === null) return { state: 'stopped' }

  const vars = await envOf($, cwd)
  const script = await $.fs.read(`${cwd}/bin/server`).catch(() => '')

  return { state: 'running', url: siteUrl(announcedUrl(script, vars), direct) }
}

export async function findGit($: EngineInterface, cwd: string): Promise<Git | null> {
  try {
    const status = parseStatus(await sh($, 'git', ['status', '--porcelain=v2', '--branch'], cwd))
    // Commits no remote branch holds, whether or not the branch has an upstream.
    const unpushed = await sh($, 'git', ['rev-list', '--count', 'HEAD', '--not', '--remotes'], cwd)

    return { ...status, unpushed: Number(unpushed.trim()) || 0 }
  } catch {
    return null
  }
}

/** The Docker services, Messenger workers and logged errors of the project. */
export async function findStack($: EngineInterface, cwd: string): Promise<Stack> {
  let services: Stack['services'] = null
  for (const file of COMPOSE_FILES) {
    if (!(await $.fs.exists(`${cwd}/${file}`))) continue
    services = await sh($, 'docker', ['compose', 'ps', '-a', '--format', 'json'], cwd)
      .then(parseServices)
      .catch(() => 'off' as const)
    break
  }
  const errors = await findErrors($, cwd)
  const messenger = `${cwd}/config/packages/messenger.yaml`
  if (!(await $.fs.exists(messenger))) return { services, workers: null, errors }

  const consumers = []
  for (const consumer of parseConsumers(await pgrep($, 'messenger:consume'))) {
    if (await worksIn($, consumer.pid, cwd)) consumers.push(consumer)
  }

  if (consumers.length === 0 && !usesQueue(await $.fs.read(messenger).catch(() => '')))
    return { services, workers: null, errors }

  return {
    services,
    workers: { count: consumers.length, queues: [...new Set(consumers.flatMap(one => one.queues))].sort() },
    errors,
  }
}

/** A pull request, else the checked out branch's; null when GitHub knows none. */
export async function findPullRequest(
  $: EngineInterface,
  cwd: string,
  number?: number,
): Promise<PullRequest | null> {
  try {
    const which = number === undefined ? [] : [String(number)]
    const found = JSON.parse(
      await sh($, 'gh', ['pr', 'view', ...which, '--json', 'number,title,url,state,isDraft,statusCheckRollup'], cwd),
    )

    return {
      number: found.number,
      title: found.title,
      url: found.url,
      state: found.state === 'OPEN' ? (found.isDraft ? 'draft' : 'open') : found.state === 'MERGED' ? 'merged' : 'closed',
      ci: ciOf(found.statusCheckRollup ?? []),
    }
  } catch {
    return null
  }
}
