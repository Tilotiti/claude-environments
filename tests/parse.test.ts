import { expect, test } from 'claude-code/testing'

import { errorsIn, remoteErrorsIn } from '../hooks/logs'
import { ciOf, parseConsumers, parseServices, parseStatus, problemsOf, prNumbersIn, usesQueue } from '../hooks/parse'

test('git status gives the branch, the commit and the changed files', async () => {
  const text = [
    '# branch.oid ae33791',
    '# branch.head claude/menu',
    '# branch.ab +2 -0',
    '1 .M N... 100644 100644 100644 a b file',
    '2 R. N... 100644 100644 100644 a b R100 new\told',
    '? untracked',
    '',
  ].join('\n')
  expect(parseStatus(text)).toEqual({ branch: 'claude/menu', head: 'ae33791', changed: 3 })
})

test('compose lists its services, as lines or as an array', async () => {
  const lines = '{"Service":"b","State":"exited"}\n{"Service":"a","State":"running","Health":""}\n'
  const expected = [
    { name: 'a', isUp: true },
    { name: 'b', isUp: false },
  ]
  expect(parseServices(lines)).toEqual(expected)
  expect(parseServices('[{"Service":"a","State":"running","Health":"unhealthy"}]')).toEqual([
    { name: 'a', isUp: false },
  ])
  expect(parseServices('')).toEqual([])
})

test('only PHP consumers count, not the CLI that wraps them', async () => {
  const text = [
    '52213 symfony console messenger:consume async_priority async --time-limit=3600',
    '52222 /opt/homebrew/Cellar/php/8.5.12_1/bin/php /s/bin/console messenger:consume async_priority async --time-limit=3600',
  ].join('\n')
  expect(parseConsumers(text)).toEqual([{ pid: '52222', queues: ['async_priority', 'async'] }])
})

test('a pull request is green only when every check is', async () => {
  expect(ciOf([])).toBeNull()
  expect(ciOf([{ state: 'SUCCESS' }, { status: 'COMPLETED', conclusion: 'SKIPPED' }])).toBe('ok')
  expect(ciOf([{ state: 'SUCCESS' }, { status: 'IN_PROGRESS', conclusion: '' }])).toBe('running')
  expect(ciOf([{ state: 'PENDING' }, { status: 'COMPLETED', conclusion: 'FAILURE' }])).toBe('failed')
})

test('a stopped site has no problem to report', async () => {
  const here = {
    folder: 'shop',
    git: null,
    services: 'off' as const,
    workers: { count: 0, queues: [] },
    errors: { recent: 0, last: [] },
  }
  expect(problemsOf({ ...here, site: { state: 'stopped' } })).toEqual([])
  expect(problemsOf({ ...here, site: { state: 'running', url: 'https://a.wip/' } })).toEqual([
    'Docker is off',
    'No worker',
  ])
})

test('the logs give the errors of the day, and count those of the last hour', async () => {
  const now = Date.parse('2026-11-30T12:00:00+00:00')
  const app = [
    '[2026-11-28T10:00:00+00:00] app.ERROR: too old [] []',
    '[2026-11-30T08:00:00+00:00] request.CRITICAL: this morning [] []',
    '[2026-11-30T11:59:00+00:00] doctrine.INFO: nothing [] []',
    '[2026-11-30T11:58:00+00:00] app.ERROR: just now [] []',
  ].join('\n')
  const worker = '12:00:00 CRITICAL  [messenger] message failed'

  const found = errorsIn(
    [
      { source: 'app', text: app },
      { source: 'worker', text: worker },
    ],
    now,
  )

  expect(found.recent).toBe(1)
  expect(found.last.map(one => one.source)).toEqual(['worker', 'app', 'app'])
  expect(found.last[1]!.text).toBe('app.ERROR: just now [] []')
})

test('heroku logs give router, platform and application errors', async () => {
  const text = [
    '2026-11-30T10:00:00+00:00 heroku[router]: at=error code=H12 desc="Request timeout" path="/x"',
    '2026-11-30T10:01:00+00:00 heroku[worker.1]: State changed from up to crashed',
    '2026-11-30T10:02:00+00:00 heroku[web.1]: Error R14 (Memory quota exceeded)',
    '2026-11-30T10:03:00+00:00 app[web.1]: {"message":"nothing","level_name":"WARNING","channel":"app"}',
    '2026-11-30T10:04:00+00:00 app[web.1]: PHP Fatal error: Allowed memory size exhausted',
    '2026-11-30T10:05:00+00:00 heroku[router]: at=info method=GET status=200',
  ].join('\n')
  const found = remoteErrorsIn(text)

  expect(found.count).toBe(4)
  expect(found.last[0]).toEqual({
    at: '2026-11-30T10:04:00+00:00',
    source: 'web.1',
    text: 'PHP Fatal error: Allowed memory size exhausted',
  })
})

test('a worker that ends on purpose is no crash', async () => {
  const exit = (status: number) =>
    [
      `2026-11-30T10:00:00+00:00 heroku[worker.1]: Process exited with status ${status}`,
      '2026-11-30T10:00:01+00:00 heroku[worker.1]: State changed from up to crashed',
    ].join('\n')

  expect(remoteErrorsIn(exit(0)).count).toBe(0)
  expect(remoteErrorsIn(exit(1)).count).toBe(1)
})


test('a gh command names the pull requests the session works on', async () => {
  const repo = 'me/shop'
  const of = (command: string, output = '') => prNumbersIn(command, output, repo)
  expect(of('gh pr checks 140 --watch --interval 30')).toEqual([140])
  expect(of('gh pr checks --watch --interval 30 2>&1')).toEqual([])
  expect(of('cd x && gh pr diff 12 | head -50; gh pr view #13 --json state')).toEqual([12, 13])
  expect(of('gh pr merge --merge --match-head-commit 12345 140')).toEqual([140])
  expect(of('gh pr view https://github.com/Me/Shop/pull/8')).toEqual([8])
  const body = `gh pr create --title "Suite de 99" --body "$(cat <<'EOF'\nVoir gh pr view 98\nEOF\n)"`
  expect(of(body, 'https://github.com/me/shop/pull/141\n')).toEqual([141])
  expect(of('gh pr view 5 --repo other/repo')).toEqual([])
  expect(of('gh pr create', 'https://github.com/other/repo/pull/3')).toEqual([])
  expect(of('gh pr list --limit 3')).toEqual([])
})

test('workers are expected where a transport queues, not where all run at once', async () => {
  expect(usesQueue("async:\n  dsn: '%env(MESSENGER_TRANSPORT_DSN)%'\n")).toBe(true)
  expect(usesQueue('async: amqp://localhost\n')).toBe(true)
  expect(usesQueue("failure_transport: failed\nshop_email: 'sync://'\nfailed: 'doctrine://default?queue_name=failed'\n")).toBe(false)
})
