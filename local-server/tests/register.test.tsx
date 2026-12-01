import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

const BAND = {
  plugin: 'local-server',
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
  /** False outside a Symfony project. */
  isSymfony?: boolean
}

/** A computer whose folder is a Symfony project with a listening server. */
function world(on: On, here: Here = {}) {
  const seen = { ran: [] as string[] }
  const done = (stdout: string) => ({
    value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/r/shop' }))
  on('fs.exists', () => ({ value: here.isSymfony ?? true }))
  on('fs.read', (_, e) => ({ value: here.files?.[e.path.split('/').at(-1)!] ?? '' }))
  on('env.get', () => ({ value: '/Users/me' }))
  on('process.run', (_, e) => {
    const line = e.argv.join(' ')
    seen.ran.push(line)
    const answered = here.answer?.(line)
    if (answered !== undefined) return done(answered)
    if (line.includes('server:status')) return done('Listening on https://127.0.0.1:8020\n')
    if (line.includes('status --porcelain'))
      return done('# branch.oid abc\n# branch.head feature\n1 .M N... a\n? b\n')
    if (line.includes('rev-list')) return done('2\n')
    if (line.includes('compose ps'))
      return done(
        '{"Service":"database","State":"running","Health":"healthy"}\n{"Service":"broker","State":"exited"}\n',
      )
    if (line.includes('messenger:consume'))
      return done('5 /opt/homebrew/bin/php /r/shop/bin/console messenger:consume async --time-limit=1\n')
    if (line.startsWith('lsof')) return done('p5\nn/r/shop\n')

    return done('')
  })

  return { seen }
}

/** Lets the first look of a session end. */
const settled = (clock: ReturnType<typeof mock.clock>) => clock.advance(1)

async function opened($: Engine, on: On, here: Here = {}) {
  const clock = mock.clock(on, { now: Date.parse('2026-11-30T12:00:00Z') })
  const made = world(on, here)
  await $.session.start({ cwd: '/r/shop', surface: 'desktop', isInteractive: true })
  await settled(clock)
  const ui = await $.ui.mount(BAND)

  return { ...made, clock, ui }
}

test('a running site shows what lacks, and opens in Chrome', async ($, on) => {
  const { seen, ui } = await opened($, on)

  expect(await ui.find({ type: 'Text', text: /broker stopped/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /2 to push/ })).toBeDefined()
  await ui.press({ key: 'name-server' })
  await ui.press({ key: 'open-site' })
  expect(seen.ran).toContain('open /r/shop')
  expect(seen.ran).toContain('open -a Google Chrome https://127.0.0.1:8020/')
  await ui.unmount()
  // The same row draws in a terminal.
  const terminal = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await terminal.find({ key: 'stop' })).toBeDefined()
  await terminal.unmount()
})

test('outside a Symfony project the mod draws nothing', async ($, on) => {
  const clock = mock.clock(on)
  world(on, { isSymfony: false })
  // The engine's own band, beneath the mod's.
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>nothing</Text>
  })

  await $.session.start({ cwd: '/r/shop', surface: 'desktop', isInteractive: true })
  await clock.advance(20_000)
  const ui = await $.ui.mount(BAND)

  expect(await ui.find({ type: 'Text', text: /^nothing$/ })).toBeDefined()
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
  const clock = mock.clock(on, { now: Date.parse('2026-11-30T12:00:00Z') })
  const { seen } = world(on, here)
  const calls: unknown[] = []
  on('tool.list', () => ({ value: tools.map(name => ({ name })) as never }))
  on('tool.call', (_, e) => {
    calls.push(e)

    return { result: {} }
  })
  await $.session.start({ cwd: '/r/shop', surface: 'desktop', isInteractive: true })
  await settled(clock)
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

/** Port 8020 held by the `bin/server` of another checkout, until it is killed. */
function held() {
  const port = { isHeld: true }
  const seenKill = (line: string) => {
    if (line.startsWith('kill')) port.isHeld = false
  }
  const here = stopped(line => {
    seenKill(line)
    if (line.includes('-iTCP:8020')) return port.isHeld ? '9\n' : ''
    if (line.startsWith('lsof -a -p 9 ') || line.startsWith('lsof -a -p 20 ')) return 'p9\nn/r/other-checkout\n'
    if (line === 'pgrep -lf bin/server') return '20 bash bin/server\n'
    if (line.startsWith('ps ')) return '20 1\n21 20\n'

    return undefined
  })

  return here
}

test('a held port names its folder before any press, and Take over asks first', async ($, on) => {
  const { seen, calls, ui } = await started($, on, held(), [TERMINAL])

  expect(await ui.find({ type: 'Text', text: /port 8020 used by other-checkout/ })).toBeDefined()
  expect(await ui.find({ key: 'start' })).toBeUndefined()
  await ui.press({ key: 'take-over' })
  expect(await ui.find({ type: 'Text', text: /Stop the server of other-checkout/ })).toBeDefined()
  expect(seen.ran.filter(line => line.startsWith('kill'))).toEqual([])
  await ui.press({ key: 'confirm' })

  expect(seen.ran.filter(line => line.startsWith('kill'))).toEqual(['kill -TERM 20 21'])
  expect(calls.length).toBe(1)
  expect(calls[0]).toMatchObject({ tool: TERMINAL, command: 'bin/server', cwd: '/r/shop' })
  await ui.unmount()
})

test('Cancel leaves the other server alone', async ($, on) => {
  const { seen, calls, ui } = await started($, on, held(), [TERMINAL])

  await ui.press({ key: 'take-over' })
  await ui.press({ key: 'cancel' })

  expect(seen.ran.filter(line => line.startsWith('kill'))).toEqual([])
  expect(calls).toEqual([])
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
  const clock = mock.clock(on, { now: Date.parse('2026-11-30T12:00:00Z') })
  const made = world(on, here)
  on('tool.list', () => ({ value: [] as never }))
  await $.session.start({ cwd: '/r/shop', surface: 'desktop', isInteractive: true })
  await settled(clock)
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
