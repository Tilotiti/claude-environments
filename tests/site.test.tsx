import { expect, test } from 'claude-code/testing'

import { announcedUrl, listening, parseEnv, phpServer, siteUrl } from '../hooks/site'

test('a php -S command line gives its http address', async () => {
  expect(phpServer('/opt/homebrew/bin/php -S 127.0.0.1:8032 -t public bin/router.php')).toBe(
    'http://127.0.0.1:8032',
  )
  expect(phpServer('php -d memory_limit=1G -S localhost:8021 bin/router.php')).toBe(
    'http://127.0.0.1:8021',
  )
  expect(phpServer('php bin/console messenger:consume async')).toBe(null)
  expect(phpServer('/usr/bin/phpstan analyse -S 1:2')).toBe(null)
})

test('a php -S server keeps the announced host on its own port, in http', async () => {
  expect(siteUrl('https://shop.localhost:8020/', 'http://127.0.0.1:8032')).toBe(
    'http://shop.localhost:8032/',
  )
})

const STATUS =
  '\u001b[32mLocal Web Server\u001b[39m\n    Listening on \u001b]8;;https://127.0.0.1:8020\u001b\\https://127.0.0.1:8020\u001b]8;;\u001b\\\n'

test('later env files win, quotes and comments go', async () => {
  const vars = {
    ...parseEnv('DOMAIN=localhost\nDOMAIN="garage.wip"\nPORT=8000 # dev\n'),
    ...parseEnv("export DOMAIN='shop.localhost'\n# DOMAIN=nope\n"),
  }

  expect(vars).toEqual({ DOMAIN: 'shop.localhost', PORT: '8000' })
})

test('the address comes from bin/server, comments skipped', async () => {
  const vars = { DOMAIN: 'shop.localhost', SERVER_PORT: '8020' }

  expect(
    announcedUrl(
      '# Runs on https://$DOMAIN:$SERVER_PORT:\nURL="https://$DOMAIN:$SERVER_PORT/"\n',
      vars,
    ),
  ).toBe('https://shop.localhost:8020/')
  expect(
    announcedUrl('log "Opening https://www.${DOMAIN} in browser"\n', vars),
  ).toBe('https://www.shop.localhost')
  expect(announcedUrl("echo 'Ready: https://drive.wip'\n", {})).toBe(
    'https://drive.wip',
  )
  expect(announcedUrl('open "https://${DOMAIN:-mcp.acme.wip}"\n', {})).toBe(
    'https://mcp.acme.wip',
  )
  expect(announcedUrl('open "https://$DOMAIN"\ncurl https://127.0.0.1:1\n', {})).toBe(
    null,
  )
  expect(
    announcedUrl('DOMAIN="${DOMAIN:-bakery.wip}"\nopen "https://${DOMAIN}"\n', {}),
  ).toBe('https://bakery.wip')
  expect(
    announcedUrl(
      'fail "Install it: https://symfony.com/download"\nopen "https://$DOMAIN"\n',
      vars,
    ),
  ).toBe('https://shop.localhost')
})

test('a server is running only when the status prints its address', async () => {
  expect(listening(STATUS)).toBe('https://127.0.0.1:8020')
  expect(listening('Local Web Server\n    Not Running\n')).toBe(null)
})

test('the announced address follows the port that really listens', async () => {
  const direct = 'https://127.0.0.1:8029'

  expect(siteUrl('https://shop.localhost:8020/', direct)).toBe(
    'https://shop.localhost:8029/',
  )
  expect(siteUrl('https://www.garage.wip', direct)).toBe('https://www.garage.wip/')
  expect(siteUrl(null, direct)).toBe('https://127.0.0.1:8029/')
})
