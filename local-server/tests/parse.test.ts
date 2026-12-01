import { expect, test } from 'claude-code/testing'

import { errorsIn } from '../hooks/logs'
import { orderRows } from '../hooks/order'
import { parseConsumers, parseServices, parseStatus, problemsOf, usesQueue } from '../hooks/parse'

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

test('a stopped site has no problem to report', async () => {
  const here = {
    folder: 'shop',
    git: null,
    services: 'off' as const,
    workers: { count: 0, queues: [] },
    errors: { recent: 0, last: [] },
    holder: null,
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

test('workers are expected where a transport queues, not where all run at once', async () => {
  expect(usesQueue("async:\n  dsn: '%env(MESSENGER_TRANSPORT_DSN)%'\n")).toBe(true)
  expect(usesQueue('async: amqp://localhost\n')).toBe(true)
  expect(usesQueue("failure_transport: failed\nshop_email: 'sync://'\nfailed: 'doctrine://default?queue_name=failed'\n")).toBe(false)
})

test('the local server goes above the pipeline, and nothing else moves', async () => {
  const of = (...plugins: string[]) => orderRows(plugins.map(plugin => ({ plugin }))).map(row => row.plugin)
  expect(of('heroku-pipeline', 'local-server')).toEqual(['local-server', 'heroku-pipeline'])
  expect(of('other', 'heroku-pipeline', 'third', 'local-server')).toEqual(['other', 'local-server', 'heroku-pipeline', 'third'])
  expect(of('local-server', 'heroku-pipeline')).toEqual(['local-server', 'heroku-pipeline'])
  expect(of('local-server', 'other')).toEqual(['local-server', 'other'])
})
