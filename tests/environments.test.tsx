import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { checkOf, deployState, gateOf, repoSlug, targetsOf } from '../hooks/pipeline'
import type { App, Card, Main } from '../types'

const app = (name: string, stage: App['stage'], commit: string, extra: Partial<App> = {}): App => ({
  id: name,
  name,
  url: `https://${name}.example`,
  stage,
  releaseId: `release-${name}`,
  version: 1,
  commit,
  deployedAt: '2026-11-30T10:00:00Z',
  deploy: 'ok',
  build: null,
  ...extra,
})

const release = (status: string, current: boolean, version: number) => ({
  id: `r${version}`,
  version,
  status,
  current,
  created_at: `2026-11-30T10:0${version}:00Z`,
  slug: { id: `slug${version}` },
})

test('a git remote gives its GitHub repository', async () => {
  expect(repoSlug('git@github.com:Acme-co/MyShop.git')).toBe('acme-co/myshop')
  expect(repoSlug('https://github.com/a/b')).toBe('a/b')
  expect(repoSlug('https://git.heroku.com/myshop-hub.git')).toBeNull()
  expect(repoSlug(null)).toBeNull()
})

test('the deploy state reads the build and the releases', async () => {
  const ok = release('succeeded', true, 1)
  const build = (status: string) => ({ id: 'b', status, created_at: '2026-11-30T11:00:00Z' })
  expect(deployState([ok], build('succeeded'))).toBe('ok')
  expect(deployState([ok], build('pending'))).toBe('building')
  expect(deployState([release('pending', false, 2), ok], undefined)).toBe('releasing')
  expect(deployState([release('failed', false, 2), ok], undefined)).toBe('failed')
  expect(deployState([ok], build('failed'))).toBe('failed')
  expect(deployState([], undefined)).toBe('none')
})

test('the CI check is the last run of the commit', async () => {
  const runs = [
    { number: 1, status: 'failed', commit_sha: 'x' },
    { number: 2, status: 'succeeded', commit_sha: 'x' },
  ]
  expect(checkOf(runs, 'x')).toEqual({ state: 'ok', number: 2 })
  expect(checkOf(runs, 'y')).toBeNull()
})

test('promotion goes to the next stage, for apps that differ and are still', async () => {
  const staging = app('s', 'staging', 'new')
  const apps = [
    app('r', 'review', 'other'),
    staging,
    app('p1', 'production', 'old'),
    app('p2', 'production', 'new'),
    app('p3', 'production', 'old', { deploy: 'releasing' }),
  ]
  expect(targetsOf(staging, apps).map(one => one.name)).toEqual(['p1'])
  expect(targetsOf(apps[0]!, apps)).toEqual([])
  expect(targetsOf(apps[2]!, apps)).toEqual([])
  // A moving source keeps its current release: it can be forced.
  expect(targetsOf({ ...staging, deploy: 'building' }, apps).map(one => one.name)).toEqual(['p1'])
})

test('staging is ready only with the head of main, green and at rest', async () => {
  const card = (name: string, stage: App['stage'], extra: Partial<Card> = {}): Card => ({
    ...app(name, stage, 'abcdef1234'),
    ci: null,
    buildCi: null,
    behind: null,
    targets: [],
    dynos: [],
    ...extra,
  })
  const staging = card('s', 'staging')
  const cards = [staging, card('p', 'production')]
  const head = (ci: Main['ci'], commit = 'abcdef1234'): Main => ({ commit, ci })
  const of = (main: Main | null, source = staging) => gateOf(source, cards, main)

  expect(of(head('ok'))).toEqual({ state: 'ready', text: 'Ready for production · CI passed' })
  expect(of(head('running', 'fedcba9876'))).toEqual({ state: 'waiting', text: 'Wait: main CI running' })
  expect(of(head('failed', 'fedcba9876'))).toEqual({ state: 'failed', text: 'main CI failed on fedcba9' })
  expect(of(head('ok', 'fedcba9876'))).toEqual({ state: 'waiting', text: 'Wait: fedcba9 not deployed yet' })
  expect(of(head(null))?.state).toBe('unknown')
  expect(of(null)).toEqual({ state: 'unknown', text: 'CI unknown' })
  expect(of(head('ok'), { ...staging, deploy: 'releasing' })?.text).toBe('Wait: release in progress')
  expect(of(head('ok'), { ...staging, deploy: 'failed' })?.state).toBe('failed')
  expect(of(head('ok'), { ...staging, dynos: [{ type: 'worker', up: 0, wanted: 1, crashed: 1 }] })?.state).toBe('failed')
  expect(of(head('ok'), cards[1]!)).toBeNull()
  // Behind a development stage, main does not feed staging.
  expect(gateOf(staging, [card('d', 'development'), ...cards], head('failed'))).toBeNull()
})

const BAND = {
  plugin: 'environments',
  component: 'AbovePrompt',
  surface: 'desktop',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

/** What a test changes about this computer. */
type Here = {
  /** Answers a command before the usual ones do; read at each run. */
  answer?: (line: string) => string | undefined
  files?: Record<string, string>
}

/**
 * A computer and a Heroku with one staging app ahead of two production apps.
 * `isSymfony`: the folder is a Symfony project whose server listens.
 */
function world(on: On, remote: string, isSymfony = false, here: Here = {}) {
  const seen = {
    posts: [] as unknown[],
    opened: [] as string[],
    toasts: [] as string[],
    ran: [] as string[],
    read: [] as string[],
  }
  const heroku = { build: '2026-11-30T10:00:00Z' }
  const done = (stdout: string) => ({
    value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'environments' } }))
  on('session.cwd', () => ({ value: '/r/shop' }))
  on('fs.exists', () => ({ value: isSymfony }))
  on('fs.read', (_, e) => ({ value: here.files?.[e.path.split('/').at(-1)!] ?? '' }))
  on('env.get', () => ({ value: '/Users/me' }))
  on('session.repo', () => ({ value: { root: '/r', remote, internal: false, name: null } }))
  on('ui.open', (_, e) => {
    seen.opened.push(e.id)

    return { value: { isPlaced: true } }
  })
  on('session.id', () => ({ value: 'S1' }))
  on('ui.toast', (_, e) => {
    seen.toasts.push(JSON.stringify(e))

    return { value: undefined }
  })
  on('process.run', (_, e) => {
    const line = e.argv.join(' ')
    seen.ran.push(line)
    const answered = here.answer?.(line)
    if (answered !== undefined) return done(answered)
    if (line.includes('server:status')) return done('Listening on https://127.0.0.1:8020\n')
    if (line.includes('auth:token')) return done('token\n')
    if (line.includes('logs -a'))
      return done(
        [
          '2026-11-30T11:50:00+00:00 app[worker.1]: {"message":"boom","level_name":"CRITICAL","channel":"messenger","context":{"mail":"secret@example.com"}}',
          '2026-11-30T11:51:00+00:00 app[web.1]: {"message":"fine","level_name":"INFO","channel":"app"}',
        ].join('\n'),
      )
    if (line.includes('status --porcelain'))
      return done('# branch.oid abc\n# branch.head feature\n1 .M N... a\n? b\n')
    if (line.includes('rev-list')) return done('2\n')
    if (line.includes('api graphql')) return done('{"commit":"newcommit","state":"SUCCESS"}')
    // `gh pr view` alone reads the branch's pull request, number 7.
    if (line.includes('pr view')) {
      const number = Number(/pr view (\d+)/.exec(line)?.[1] ?? 7)

      return done(
        JSON.stringify({
          number,
          title: number === 7 ? 'A menu' : `Other ${number}`,
          url: `https://github.com/me/shop/pull/${number}`,
          state: number === 11 ? 'MERGED' : 'OPEN',
          isDraft: false,
          statusCheckRollup: [{ state: 'SUCCESS' }],
        }),
      )
    }
    if (line.includes('compose ps'))
      return done(
        '{"Service":"database","State":"running","Health":"healthy"}\n{"Service":"broker","State":"exited"}\n',
      )
    if (line.includes('messenger:consume'))
      return done('5 /opt/homebrew/bin/php /r/shop/bin/console messenger:consume async --time-limit=1\n')
    if (line.startsWith('lsof')) return done('p5\nn/r/shop\n')

    return done(JSON.stringify({ ahead: 2, missing: 0, titles: ['first', 'second'] }))
  })
  on('http.fetch', (_, e) => {
    const path = e.url.replace(/^https:\/\/[^/]+/, '')
    const isStaging = path.startsWith('/apps/s')
    seen.read.push(path)
    let body: unknown = []
    if (e.init?.method === 'POST') {
      seen.posts.push(JSON.parse(String(e.init.body)))
      body = { id: 'promo' }
    } else if (path.endsWith('/formation'))
      body = ['release', 'web', 'worker'].map(type => ({ type, quantity: type === 'release' ? 0 : 1 }))
    else if (path.endsWith('/dynos'))
      body = [
        { type: 'web', state: 'up' },
        { type: 'worker', state: path.startsWith('/apps/p1/') ? 'crashed' : 'up' },
      ]
    else if (path === '/pipelines') body = [{ id: 'P', name: 'shop' }]
    else if (path === '/pipelines/P/repository') body = { repository: { name: 'me/shop' } }
    else if (path === '/pipelines/P/review-apps')
      body = [7, 9, 30].map(number => ({ pr_number: number, status: 'created', app: { id: `r${number}` } }))
    else if (path === '/pipelines/P/pipeline-couplings')
      body = [
        { app: { id: 'r7' }, stage: 'review' },
        { app: { id: 'r30' }, stage: 'review' },
        { app: { id: 's' }, stage: 'staging' },
        { app: { id: 'p1' }, stage: 'production' },
        { app: { id: 'p2' }, stage: 'production' },
      ]
    else if (path.endsWith('/builds'))
      body = [{ id: 'b', status: 'succeeded', created_at: heroku.build, source_blob: { version: 'newcommit' } }]
    else if (path.endsWith('/releases'))
      body = [{ ...release('succeeded', true, 1), id: `release-${path.split('/')[2]}`, slug: { id: isStaging ? 'new' : 'old' } }]
    else if (path.includes('/slugs/')) body = { commit: isStaging ? 'newcommit' : 'oldcommit' }
    else if (path.endsWith('/promotion-targets')) body = [{ status: 'pending', error_message: null }]
    else if (path.startsWith('/apps/'))
      body = { name: `shop-${path.split('/')[2]}`, web_url: 'https://shop.example' }

    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(body) } }
  })

  return { seen, heroku }
}

const run = { command: 'environments', args: '', origin: { kind: 'person' }, presentation: {} } as never

/** A session with its store, its clock and the band mounted. */
async function opened($: Engine, on: On, remote = 'git@github.com:me/shop.git', isSymfony = false, here: Here = {}) {
  mock.store(on)
  const clock = mock.clock(on, { now: Date.parse('2026-11-30T12:00:00Z') })
  const made = world(on, remote, isSymfony, here)
  await $.session.start({ cwd: '/r/shop', surface: 'desktop', isInteractive: true })
  await $.command.run(run)
  const ui = await $.ui.mount(BAND)

  return { ...made, clock, ui }
}

test('a confirmed promotion posts the release read, to the picked apps only', async ($, on) => {
  const { seen, ui } = await opened($, on)

  await ui.press({ key: 'promote-s' })
  expect(seen.posts).toEqual([])
  expect(await ui.find({ type: 'Text', text: /first/ })).toBeDefined()
  await ui.press({ key: 'pick-p2' })
  await ui.press({ key: 'confirm' })

  expect(seen.posts).toEqual([
    {
      pipeline: { id: 'P' },
      source: { app: { id: 's' }, release: { id: 'release-s' } },
      targets: [{ app: { id: 'p1' } }],
    },
  ])
  expect(await ui.find({ type: 'Text', text: /Promoting to/ })).toBeDefined()
  await ui.unmount()
})

test('the band alone shows the environments: no pane ever opens', async ($, on) => {
  const { seen, clock, ui } = await opened($, on, 'git@github.com:me/shop.git', true)
  await clock.advance(200_000)

  for (const key of ['name-local', 'name-pr-7', 'name-s', 'name-p1', 'name-p2'])
    expect(await ui.find({ key })).toBeDefined()
  await ui.press({ key: 'name-local' })
  expect(seen.ran).toContain('open /r/shop')
  expect(await ui.find({ type: 'Text', text: /broker stopped/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /worker crashed/ })).toBeDefined()
  for (const key of ['open-site', 'open-r7', 'open-s', 'name-pr-7', 'name-s']) await ui.press({ key })
  for (const url of [
    'https://127.0.0.1:8020/',
    'https://shop.example',
    'https://github.com/me/shop/pull/7',
    'https://dashboard.heroku.com/apps/shop-s',
  ])
    expect(seen.ran).toContain(`open -a Google Chrome ${url}`)
  expect(seen.opened).toEqual([])
  await ui.unmount()
  // The same rows draw in a terminal.
  const terminal = await $.ui.mount({ ...BAND, surface: 'terminal' })
  for (const key of ['name-pr-7', 'open-r7', 'open-s']) expect(await terminal.find({ key })).toBeDefined()
  await terminal.unmount()
})

test('only the review apps of the session pull requests are read and shown', async ($, on) => {
  on('tool.call', () => ({ result: {} }))
  const { seen, clock, ui } = await opened($, on)
  expect(await ui.find({ key: 'name-pr-9' })).toBeUndefined()
  expect(seen.read.filter(path => /^\/apps\/r(9|30)\b/.test(path))).toEqual([])

  // The session reads pull request 9, and 11, which is merged already.
  await $.tool.call({ tool: 'Bash', command: 'gh pr diff 9 && gh pr view 11' })
  await clock.advance(70_000)

  expect(await ui.find({ key: 'name-pr-9' })).toBeDefined()
  expect(await ui.find({ key: 'open-r9' })).toBeDefined()
  expect(await ui.find({ key: 'name-pr-11' })).toBeUndefined()
  expect(await ui.find({ key: 'name-pr-30' })).toBeUndefined()
  expect(seen.read.filter(path => /^\/apps\/r30\b/.test(path))).toEqual([])
  await ui.unmount()
})

test('a merge shows the build it waits for, on the first stage', async ($, on) => {
  on('tool.call', () => ({ result: {} }))
  const { heroku, clock, ui } = await opened($, on)

  await $.tool.call({ tool: 'Bash', command: 'gh pr merge 7 --merge' })
  await clock.advance(10_000)
  expect(await ui.find({ type: 'Text', text: /build expected/ })).toBeDefined()

  heroku.build = '2026-11-30T12:03:00Z'
  await clock.advance(70_000)
  expect(await ui.find({ type: 'Text', text: /build expected/ })).toBeUndefined()
  await ui.unmount()
})

test('a new staging build is announced once', async ($, on) => {
  const { seen, heroku, clock, ui } = await opened($, on)
  await clock.advance(70_000)
  expect(seen.toasts).toEqual([])

  heroku.build = '2026-11-30T12:02:00Z'
  await clock.advance(70_000)
  expect(seen.toasts.length).toBe(1)
  await ui.unmount()
})

test('a folder with neither a site nor a pipeline stays silent', async ($, on) => {
  mock.store(on)
  const clock = mock.clock(on)
  const { seen } = world(on, 'git@github.com:me/other.git')
  // The engine's own band, beneath the mod's.
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>nothing</Text>
  })

  await $.session.start({ cwd: '/r/shop', surface: 'desktop', isInteractive: true })
  await clock.advance(200_000)
  const answer = await $.command.run(run)
  const ui = await $.ui.mount(BAND)

  expect(await ui.find({ type: 'Text', text: /^nothing$/ })).toBeDefined()
  expect(seen.opened).toEqual([])
  expect(answer.text).toMatch(/Nothing to show/)
  await ui.unmount()
})

const TERMINAL = 'mcp__terminal__run_in_terminal'

/** A stopped Symfony project whose `bin/server` listens on 8020. */
const stopped = (extra: (line: string) => string | undefined = () => undefined): Here => ({
  files: { '.env.dev': 'SERVER_PORT=8020\n' },
  answer: line =>
    extra(line) ??
    (line.includes('server:status') ? 'Not Running\n' : line.startsWith('pgrep') ? '' : undefined),
})

async function started($: Engine, on: On, here: Here, tools: string[]) {
  mock.store(on)
  mock.clock(on, { now: Date.parse('2026-11-30T12:00:00Z') })
  const { seen } = world(on, 'git@github.com:me/other.git', true, here)
  const calls: unknown[] = []
  on('tool.list', () => ({ value: tools.map(name => ({ name })) as never }))
  on('tool.call', (_, e) => {
    calls.push(e)

    return { result: {} }
  })
  await $.session.start({ cwd: '/r/shop', surface: 'desktop', isInteractive: true })
  await $.command.run(run)
  const ui = await $.ui.mount(BAND)

  return { seen, calls, ui }
}

test('Start runs bin/server in the app terminal', async ($, on) => {
  const { calls, ui } = await started($, on, stopped(line => (line.includes('-iTCP:8020') ? '' : undefined)), [TERMINAL])

  await ui.press({ key: 'start' })

  expect(calls.length).toBe(1)
  expect(calls[0]).toMatchObject({ tool: TERMINAL, command: 'bin/server', cwd: '/r/shop' })
  expect(await ui.find({ type: 'Text', text: /Starting/ })).toBeDefined()
  await ui.unmount()
})

test('a port another folder holds stops the start, and says who', async ($, on) => {
  const here = stopped(line => {
    if (line.includes('-iTCP:8020')) return '9\n'
    if (line.startsWith('lsof -a -p 9')) return 'p9\nn/r/other-checkout\n'

    return undefined
  })
  const { calls, ui } = await started($, on, here, [TERMINAL])

  await ui.press({ key: 'start' })

  expect(calls).toEqual([])
  expect(await ui.find({ type: 'Text', text: /Port 8020 is held by other-checkout/ })).toBeDefined()
  await ui.unmount()
})

test('without the app terminal, bin/server opens in Terminal', async ($, on) => {
  const { seen, ui } = await started($, on, stopped(line => (line.includes('-iTCP:8020') ? '' : undefined)), [])

  await ui.press({ key: 'start' })

  expect(seen.ran).toContain('open -a Terminal /r/shop/bin/server')
  await ui.unmount()
})

test('Stop ends the script of this folder and its children, nothing else', async ($, on) => {
  const here: Here = {
    answer: line => {
      if (line === 'pgrep -lf bin/server')
        return '10 bash bin/server --no-browser\n20 bash bin/server\n30 /bin/zsh -c tail bin/server\n'
      if (line.startsWith('lsof -a -p 10')) return 'n/r/shop\n'
      if (line.startsWith('lsof -a -p 20')) return 'n/r/other\n'
      if (line.startsWith('ps ')) return '10 1\n11 10\n12 11\n20 1\n21 20\n'

      return undefined
    },
  }
  const { seen, ui } = await started($, on, here, [])

  await ui.press({ key: 'stop' })

  expect(seen.ran.filter(line => line.startsWith('kill'))).toEqual(['kill -TERM 10 11 12'])
  await ui.unmount()
})

test('the logged errors go to the prompt box, unsent', async ($, on) => {
  const filled: string[] = []
  on('prompt.fill', (_, e) => {
    filled.push(`${e.mode}:${e.text}`)

    return { isFilled: true }
  })
  const here: Here = {
    answer: line =>
      line.startsWith('tail') && line.endsWith('dev.log')
        ? '[2026-11-30T11:59:00+00:00] request.CRITICAL: boom [] []\n'
        : line.startsWith('tail')
          ? ''
          : undefined,
  }
  const { ui } = await started($, on, here, [])

  await ui.press({ key: 'give-errors' })

  expect(filled.length).toBe(1)
  expect(filled[0]).toMatch(/^insert:/)
  expect(filled[0]).toMatch(/boom/)
  await ui.unmount()
})

test('an app logs are read on a press, and given without their context', async ($, on) => {
  const filled: string[] = []
  on('prompt.fill', (_, e) => {
    filled.push(e.text)

    return { isFilled: true }
  })
  const { seen, ui } = await opened($, on)
  expect(seen.ran.filter(line => line.includes('logs -a'))).toEqual([])

  await ui.press({ key: 'errors-p1' })
  expect(seen.ran).toContain('heroku logs -a shop-p1 -n 1500')
  expect(await ui.find({ type: 'Text', text: /messenger: boom$/ })).toBeDefined()

  await ui.press({ key: 'give-p1' })
  expect(filled[0]).toMatch(/messenger: boom/)
  expect(filled[0]).not.toMatch(/secret@example/)

  await ui.press({ key: 'close-p1' })
  expect(await ui.find({ type: 'Text', text: /boom/ })).toBeUndefined()
  await ui.unmount()
})

const HEAD = (state: string, commit = 'newcommit') => (line: string) =>
  line.includes('api graphql') ? JSON.stringify({ commit, state }) : undefined

test('a green head of main offers the promotion', async ($, on) => {
  const { ui } = await opened($, on)

  expect(await ui.find({ type: 'Text', text: /Ready for production/ })).toBeDefined()
  expect(await ui.find({ key: 'promote-s', text: /Promote/ })).toBeDefined()
  await ui.press({ key: 'promote-s' })
  expect(await ui.find({ key: 'confirm', text: /Confirm/ })).toBeDefined()
  await ui.unmount()
})

test('a red head of main leaves the forced promotion alone, with its reason', async ($, on) => {
  const { seen, ui } = await opened($, on, 'git@github.com:me/shop.git', false, { answer: HEAD('FAILURE', 'broken99') })

  expect(await ui.find({ type: 'Text', text: /main CI failed on broken9/ })).toBeDefined()
  expect(await ui.find({ key: 'promote-s', text: /Force/ })).toBeDefined()
  await ui.press({ key: 'promote-s' })
  expect(await ui.find({ type: 'Text', text: /broken9 stays out of this promotion/ })).toBeDefined()
  expect(seen.posts).toEqual([])
  await ui.press({ key: 'confirm' })
  expect(seen.posts.length).toBe(1)
  await ui.unmount()
})

test('the press reads main again: a merge since the last look is told', async ($, on) => {
  const here: Here = {}
  const { ui } = await opened($, on, 'git@github.com:me/shop.git', false, here)
  here.answer = HEAD('PENDING', 'later555')

  await ui.press({ key: 'promote-s' })

  expect(await ui.find({ type: 'Text', text: /main CI running/ })).toBeDefined()
  expect(await ui.find({ key: 'confirm', text: /Force promotion/ })).toBeDefined()
  await ui.unmount()
})

/** A project with a queue, whose server and then workers come up as the test says. */
function booting() {
  const boot = { isServing: false, hasWorkers: false }
  const here: Here = {
    files: { '.env.dev': 'SERVER_PORT=8020\n', 'messenger.yaml': "dsn: '%env(MESSENGER_TRANSPORT_DSN)%'\n" },
    answer: line => {
      if (line.includes('server:status')) return boot.isServing ? 'Listening on https://127.0.0.1:8020\n' : 'Not Running\n'
      if (line.includes('-iTCP:8020')) return ''
      if (line.includes('compose ps')) return '{"Service":"database","State":"running","Health":"healthy"}'
      if (line.startsWith('pgrep'))
        return boot.hasWorkers && line.includes('messenger:consume')
          ? '5 /opt/homebrew/bin/php /r/shop/bin/console messenger:consume async\n'
          : ''

      return undefined
    },
  }

  return { boot, here }
}

async function booted($: Engine, on: On, here: Here) {
  mock.store(on)
  const clock = mock.clock(on, { now: Date.parse('2026-11-30T12:00:00Z') })
  const made = world(on, 'git@github.com:me/other.git', true, here)
  on('tool.list', () => ({ value: [] as never }))
  await $.session.start({ cwd: '/r/shop', surface: 'desktop', isInteractive: true })
  await $.command.run(run)
  const ui = await $.ui.mount(BAND)

  return { ...made, clock, ui }
}

test('a start lasts until the workers are up, without a warning on the way', async ($, on) => {
  const { boot, here } = booting()
  const { clock, ui } = await booted($, on, here)

  await ui.press({ key: 'start' })
  boot.isServing = true
  await clock.advance(10_000)
  expect(await ui.find({ type: 'Text', text: /Starting/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /No worker/ })).toBeUndefined()

  boot.hasWorkers = true
  await clock.advance(10_000)
  expect(await ui.find({ type: 'Text', text: /Starting|No worker/ })).toBeUndefined()
  await ui.unmount()
})

test('a start that never gets its workers says so, until they show', async ($, on) => {
  const { boot, here } = booting()
  const { clock, ui } = await booted($, on, here)

  await ui.press({ key: 'start' })
  boot.isServing = true
  await clock.advance(190_000)
  expect(await ui.find({ type: 'Text', text: /Incomplete start/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /No worker/ })).toBeDefined()

  boot.hasWorkers = true
  await clock.advance(10_000)
  expect(await ui.find({ type: 'Text', text: /Incomplete|No worker/ })).toBeUndefined()
  await ui.unmount()
})

test('a sleeping Docker is started before bin/server', async ($, on) => {
  const { here } = booting()
  here.files!['server'] = 'docker compose up -d --wait\n'
  const before = here.answer!
  here.answer = line => {
    if (line.endsWith('docker info')) throw new Error('Cannot connect to the Docker daemon')

    return before(line)
  }
  const { seen, ui } = await booted($, on, here)

  await ui.press({ key: 'start' })

  const started = seen.ran.findIndex(line => line.startsWith('docker desktop start'))
  expect(started).toBeGreaterThan(-1)
  expect(seen.ran.indexOf('open -a Terminal /r/shop/bin/server')).toBeGreaterThan(started)
  await ui.unmount()
})
