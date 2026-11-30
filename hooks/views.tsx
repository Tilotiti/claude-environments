// What the band draws. No `$` here: the hook hands in the surface's elements,
// the data and what a press does.
import type { ElementChildren, Elements } from 'claude-code'

import type {
  AppErrors,
  Card,
  Confirm,
  Local,
  LogError,
  Pipeline,
  Promotion,
  PullRequest,
  Review,
  ServerAction,
  Verdict,
  View,
} from '../types'
import { STAGES, ago, gateOf, hasCrashed, isMoving, plural, short, stepsOf } from './pipeline'
import type { Step } from './pipeline'
import { problemsOf } from './parse'

type Desktop = Elements['desktop']
export type UI = Pick<Desktop, 'Box' | 'Text' | 'Button'> & {
  /** Absent on the terminal, which draws a glyph instead. */
  Svg?: Desktop['Svg']
}

type RenderChildren = ElementChildren['children']

export type Actions = {
  open: (url: string) => unknown
  openFolder: () => unknown
  start: () => unknown
  stop: () => unknown
  giveErrors: () => unknown
  readErrors: (appId: string) => unknown
  giveAppErrors: (appId: string) => unknown
  closeErrors: (appId: string) => unknown
  ask: (sourceId: string) => unknown
  toggle: (targetId: string) => unknown
  confirm: () => unknown
  cancel: () => unknown
  dismiss: () => unknown
}

export type Data = {
  local: Local
  pulls: PullRequest[]
  reviews: Review[]
  server: ServerAction
  appErrors: Record<string, AppErrors>
  pipeline: Pipeline | null
  view: View | null
  mergedAt: number | null
  confirm: Confirm | null
  promotion: Promotion | null
  note: string | null
  now: number
}

// Translucent, so that they read on the light and the dark theme.
const CARD = '#8080800d'
const LINE = '#80808038'
const PAINT = { ok: '#22a35a', running: '#d98700', failed: '#e04848', waiting: '#80808040' }

const svg = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${body}</svg>`

/** A step of a deployment, or something that works but asks for a look. */
type Status = Step | 'warning'

function icon({ Svg, Text }: UI, step: Status) {
  const label = { ok: 'done', running: 'in progress', failed: 'failed', waiting: 'to come', warning: 'to check' }[step]
  if (!Svg)
    return <Text>{{ ok: '✓', running: '●', failed: '✗', waiting: '○', warning: '!' }[step]}</Text>
  const paint = step === 'warning' ? PAINT.running : PAINT[step]
  const body = {
    warning: `<path d="M8 1.5 15 14H1Z" fill="${paint}" stroke="${paint}" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6v3.5M8 11.8v.1" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>`,
    ok: `<circle cx="8" cy="8" r="7" fill="${paint}"/><path d="M4.8 8.3l2.2 2.2 4.2-4.6" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`,
    running: `<circle cx="8" cy="8" r="6" fill="none" stroke="#80808040" stroke-width="2"/><path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="${paint}" stroke-width="2" stroke-linecap="round"><animateTransform attributeName="transform" type="rotate" from="0 8 8" to="360 8 8" dur="0.9s" repeatCount="indefinite"/></path>`,
    failed: `<circle cx="8" cy="8" r="7" fill="${paint}"/><path d="M5.5 5.5l5 5m0-5l-5 5" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>`,
    waiting: `<circle cx="8" cy="8" r="6" fill="none" stroke="#808080" stroke-width="1.5" stroke-dasharray="3 3"/>`,
  }[step]

  return <Svg source={svg(16, 16, body)} alt={label} width={16} height={16} />
}

export type Steps = { ci: Step; build: Step; release: Step }

// One width for every bar: three of them end each moving row, so they line up
// whatever the row's name, text and buttons.
const BAR = 64
const STEP_NAMES = { ci: 'CI', build: 'Build', release: 'Release' }
const STEP_STATES = { ok: 'done', running: 'in progress', failed: 'failed', waiting: 'to come' }

/** A progress segment; the running one slides. */
function bar({ Svg, Text }: UI, step: Step, alt: string) {
  if (!Svg) return <Text>{{ ok: '━━━━━━━', running: '━━╺╺╺╺╺', failed: '✗✗✗✗✗✗✗', waiting: '╌╌╌╌╌╌╌' }[step]}</Text>
  const slide =
    step === 'running'
      ? `<rect width="26" height="4" rx="2" fill="${PAINT.running}"><animate attributeName="x" values="-26;${BAR}" dur="1.4s" repeatCount="indefinite"/></rect>`
      : ''
  const fill = step === 'running' ? '#80808040' : PAINT[step]

  return (
    <Svg
      source={svg(BAR, 4, `<rect width="${BAR}" height="4" rx="2" fill="${fill}"/>${slide}`)}
      alt={alt}
      width={BAR}
      height={4}
    />
  )
}

function bars(ui: UI, steps: Steps) {
  const { Box, Text } = ui

  return (
    <Box flexShrink={0} gap={1}>
      {(['ci', 'build', 'release'] as const).map(name => (
        <Box flexDirection="column" alignItems="center">
          {bar(ui, steps[name], `${STEP_NAMES[name]} ${STEP_STATES[steps[name]]}`)}
          <Text size="caption" dimColor={steps[name] !== 'failed'} color={steps[name] === 'failed' ? 'error' : undefined}>
            {STEP_NAMES[name]}
          </Text>
        </Box>
      ))}
    </Box>
  )
}

// A native button takes text alone, so its icon is a character; U+FE0E keeps
// macOS from drawing it as an emoji. The app collapses plain spaces, so the gap
// after the icon is an en space (U+2002).
const OPEN = '↗︎ '
const PROMOTE = '⇧︎ '
const START = '▶︎ '
const STOP = '■︎ '
const GIVE = '→︎ '
const PENDING = { starting: 'Starting…', stopping: 'Stopping…' }

const waitingLabel = (count: number) =>
  count > 0 ? `${plural(count, 'commit', 'commits')} waiting` : 'code to promote'

export const isLive = (pull: PullRequest) => pull.state === 'open' || pull.state === 'draft'

const isCreating = (review: Review) => review.status === 'pending' || review.status === 'creating'

export const isDeploying = (view: View | null, reviews: Review[]) =>
  Boolean(
    view?.cards.some(isMoving) ||
      reviews.some(one => isCreating(one) || (one.card && isMoving(one.card))),
  )

export const hasBand = ({ local, pipeline, pulls }: Data) => Boolean(local || pipeline || pulls.length)

const stateOf = (card: Card): Step =>
  isMoving(card)
    ? 'running'
    : card.deploy === 'failed' || hasCrashed(card)
      ? 'failed'
      : card.deploy === 'none'
        ? 'waiting'
        : 'ok'

/** Where the deployment under way stands. */
function stepsUnderWay(card: Card): Steps {
  const commit = card.build?.commit ?? card.commit ?? ''
  const steps = stepsOf(card, commit)
  // A promotion releases without a build, and a config change redeploys the same commit.
  const isReleaseOnly = card.deploy === 'releasing' && card.build?.status !== 'pending'
  const ci = (commit === card.commit ? card.ci : card.buildCi)?.state

  return {
    // Heroku builds once the CI passed.
    ci: ci ?? 'ok',
    build: isReleaseOnly ? 'ok' : (steps?.build ?? 'ok'),
    release: isReleaseOnly ? 'running' : (steps?.release ?? 'waiting'),
  }
}

/** A pull request's way to its review app; null once nothing moves. */
function stepsOfPull(pull: PullRequest, review: Review | undefined): Steps | null {
  const card = review?.card
  const isBuilding = card ? isMoving(card) : false
  const isNew = review ? isCreating(review) : false
  if (!isBuilding && !isNew && pull.ci !== 'running') return null
  const ci: Step = pull.ci ?? 'waiting'
  if (isBuilding) return { ...stepsUnderWay(card!), ci }

  return { ci, build: isNew && ci === 'ok' ? 'running' : 'waiting', release: 'waiting' }
}

type Tone = 'success' | 'warning' | 'error'

type Row = {
  state: Status
  name: string
  /** Every name is a button: the app insets a button's text, and the names must line up. */
  onName: () => unknown
  /** Facts, in order: the plain ones dim, the others in their color. */
  facts: (false | null | undefined | { text: string; tone?: Tone })[]
  actions?: RenderChildren
  steps?: Steps | null
  below?: RenderChildren
  key: string
}

/** One environment: state, name, facts, actions, then the bars against the right edge. */
function line(ui: UI, row: Row, nameWidth: number) {
  const { Box, Text, Button } = ui

  return (
    <Box key={row.key} flexDirection="column">
      <Box alignItems="center" gap={1}>
        {icon(ui, row.state)}
        <Box width={nameWidth} flexShrink={0}>
          <Button key={`name-${row.key}`} plain label={row.name} onPress={row.onName} />
        </Box>
        <Box flexGrow={1} flexShrink={1} width={0}>
          {/* One line, cut at its end: the facts that matter come first. */}
          <Text size="caption" wrap="truncate-end">
            {row.facts
              .filter(fact => !!fact)
              .map((fact, index) => (
                <Text size="caption" dimColor={!fact.tone} color={fact.tone}>
                  {index ? ` · ${fact.text}` : fact.text}
                </Text>
              ))}
          </Text>
        </Box>
        <Box flexShrink={0} gap={1} alignItems="center">
          {row.actions}
        </Box>
        {row.steps && bars(ui, row.steps)}
      </Box>
      {row.below}
    </Box>
  )
}

function localRow(ui: UI, here: NonNullable<Local>, server: ServerAction, act: Actions): Row {
  const { Button } = ui
  const { site, git, errors } = here
  const isUp = site?.state === 'running'
  // While it starts, what is missing is what the script has yet to do.
  const problems = server.pending === 'starting' ? [] : problemsOf(here)

  return {
    key: 'local',
    name: 'Local',
    onName: act.openFolder,
    state: server.pending ? 'running' : isUp ? (problems.length ? 'warning' : 'ok') : server.note ? 'warning' : 'waiting',
    facts: [
      server.pending && { text: PENDING[server.pending], tone: 'warning' },
      !!server.note && { text: server.note, tone: 'warning' },
      !server.pending && site && { text: site.state === 'running' ? new URL(site.url).host : 'server stopped' },
      !site && git && { text: git.branch },
      ...problems.map(text => ({ text, tone: 'warning' as const })),
      git && git.unpushed > 0 && { text: `${git.unpushed} to push`, tone: 'warning' },
      git && git.changed > 0 && { text: plural(git.changed, 'changed file', 'changed files') },
    ],
    // The same order on every row: “Open” ends each of them, so they line up.
    actions: [
      errors.last.length > 0 && <Button key="give-errors" plain dimColor label={`${GIVE}Errors`} onPress={() => act.giveErrors()} />,
      site?.state === 'running' && !server.pending && <Button key="stop" plain label={`${STOP}Stop`} onPress={() => act.stop()} />,
      site?.state === 'stopped' && !server.pending && <Button key="start" plain label={`${START}Start`} onPress={() => act.start()} />,
      site?.state === 'running' && <Button key="open-site" plain label={`${OPEN}Open`} onPress={() => act.open(site.url)} />,
    ],
  }
}

function errorList(ui: UI, card: Card, errors: AppErrors, now: number, act: Actions) {
  const { Box, Text, Button } = ui
  const head =
    errors.state === 'loading'
      ? 'Reading the logs…'
      : errors.state === 'failed'
        ? errors.note
        : errors.count
          ? `${plural(errors.count, 'error', 'errors')} in the last 1500 lines`
          : 'No error in the last 1500 lines'
  const where = (one: LogError) => [one.source, one.at && ago(one.at, now)].filter(Boolean).join(' · ')

  return (
    <Box flexDirection="column" paddingX={3}>
      <Box gap={1} alignItems="center">
        <Text size="caption" color={errors.state === 'failed' ? 'error' : undefined}>{head}</Text>
        {errors.last.length > 0 && (
          <Button key={`give-${card.id}`} plain label={`${GIVE}Give to Claude`} onPress={() => act.giveAppErrors(card.id)} />
        )}
        {errors.state !== 'loading' && (
          <Button key={`close-${card.id}`} plain dimColor label="Close" onPress={() => act.closeErrors(card.id)} />
        )}
      </Box>
      {errors.last.map(one => (
        <Text size="caption" color="error" wrap="truncate-end">{`${where(one)}: ${one.text}`}</Text>
      ))}
    </Box>
  )
}

const crashedFact = (card: Card) =>
  hasCrashed(card) && {
    text: `${card.dynos.filter(one => one.crashed).map(one => one.type).join(', ')} crashed`,
    tone: 'error' as const,
  }

const logsButton = ({ Button }: UI, card: Card, data: Data, act: Actions) =>
  !data.appErrors[card.id] && (
    <Button key={`errors-${card.id}`} plain dimColor label="Logs" onPress={() => act.readErrors(card.id)} />
  )

function pullRow(ui: UI, pull: PullRequest, data: Data, act: Actions): Row {
  const { Button } = ui
  const review = data.reviews.find(one => one.pr === pull.number)
  const card = review?.card
  const isBroken = review?.status === 'errored' || (card ? card.deploy === 'failed' || hasCrashed(card) : false)
  const steps = stepsOfPull(pull, review)
  const isReady = review?.status === 'created' && card && !isMoving(card) && card.deploy === 'ok'

  return {
    key: `pr-${pull.number}`,
    name: `PR #${pull.number}`,
    onName: () => act.open(pull.url),
    state: pull.ci === 'failed' || isBroken ? 'failed' : steps ? 'running' : pull.ci === 'ok' || isReady ? 'ok' : 'waiting',
    facts: [
      pull.ci === 'failed' && { text: 'CI failed', tone: 'error' },
      isBroken && { text: 'review app failed', tone: 'error' },
      card && crashedFact(card),
      review && isCreating(review) && { text: 'review app being created', tone: 'warning' },
      data.pipeline && data.view && !review && { text: 'no review app' },
      pull.state === 'draft' && { text: 'draft' },
      { text: pull.title },
    ],
    actions: card && [
      logsButton(ui, card, data, act),
      isReady && <Button key={`open-${card.id}`} plain label={`${OPEN}Review app`} onPress={() => act.open(card.url)} />,
    ],
    steps,
    below: card && data.appErrors[card.id] && errorList(ui, card, data.appErrors[card.id]!, data.now, act),
  }
}

const GATE: Record<Verdict['state'], { icon: Status; tone: Tone }> = {
  ready: { icon: 'ok', tone: 'success' },
  waiting: { icon: 'running', tone: 'warning' },
  failed: { icon: 'failed', tone: 'error' },
  unknown: { icon: 'warning', tone: 'warning' },
}

function appRow(ui: UI, card: Card, data: Data, act: Actions): Row {
  const { Button } = ui
  const first = STAGES.slice(1).find(stage => data.view?.cards.some(one => one.stage === stage))
  // Heroku waits for the CI of the merge before it builds: nothing shows on the app yet.
  const isAwaited = data.mergedAt !== null && card.stage === first && !isMoving(card)
  const steps: Steps | null = isMoving(card)
    ? stepsUnderWay(card)
    : isAwaited
      ? { ci: 'running', build: 'waiting', release: 'waiting' }
      : null
  const late = card.behind?.ahead ?? 0
  const gate: Verdict | null = isAwaited
    ? { state: 'waiting', text: 'Wait: merged, build expected' }
    : data.view && gateOf(card, data.view.cards, data.view.main)
  const isForced = gate !== null && gate.state !== 'ready'
  // A green stage with nothing to promote says nothing.
  const shown = gate && (card.targets.length > 0 || isForced) ? gate : null

  return {
    key: card.id,
    name: card.name,
    onName: () => act.open(`https://dashboard.heroku.com/apps/${card.name}`),
    state: hasCrashed(card) ? 'failed' : shown ? GATE[shown.state].icon : stateOf(card),
    facts: [
      shown && { text: shown.text, tone: GATE[shown.state].tone },
      !shown && card.deploy === 'failed' && { text: 'deploy failed', tone: 'error' },
      !shown && crashedFact(card),
      { text: card.commit ? short(isMoving(card) ? (card.build?.commit ?? card.commit) : card.commit) : 'never deployed' },
      late > 0 && { text: `${plural(late, 'commit', 'commits')} behind`, tone: 'warning' },
      !steps && card.deployedAt !== null && { text: ago(card.deployedAt, data.now) },
    ],
    actions: [
      card.targets.length > 0 && data.promotion?.state !== 'pending' && (
        <Button
          key={`promote-${card.id}`}
          variant={isForced ? undefined : 'primary'}
          plain={isForced || undefined}
          label={`${PROMOTE}${isForced ? 'Force' : 'Promote'}`}
          onPress={() => act.ask(card.id)}
        />
      ),
      logsButton(ui, card, data, act),
      <Button key={`open-${card.id}`} plain label={`${OPEN}Open`} onPress={() => act.open(card.url)} />,
    ],
    steps,
    below: data.appErrors[card.id] && errorList(ui, card, data.appErrors[card.id]!, data.now, act),
  }
}

function confirmBox(ui: UI, confirm: Confirm, act: Actions) {
  const { Box, Text, Button } = ui
  const picked = confirm.targets.filter(target => target.picked)

  return (
    <Box flexDirection="column" gap={1}>
      <Box justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
        <Text size="heading" weight="bold">Promote {short(confirm.commit)}</Text>
        <Text size="caption" dimColor>from {confirm.source}</Text>
      </Box>
      <Box gap={1} flexWrap="wrap">
        {confirm.targets.map(target => (
          <Button
            key={`pick-${target.id}`}
            label={`${target.picked ? '☑' : '☐'}  ${target.name}`}
            onPress={() => act.toggle(target.id)}
          />
        ))}
      </Box>
      {confirm.warnings.map(text => (
        <Text color="error">{text}</Text>
      ))}
      {confirm.targets
        .filter(target => target.missing > 0)
        .map(target => (
          <Text size="caption" color="warning">
            {`Warning: ${target.name} loses ${plural(target.missing, 'commit', 'commits')} the source does not have.`}
          </Text>
        ))}
      <Box flexDirection="column">
        {confirm.titles.length === 0 && <Text size="caption" dimColor>Commit list unavailable.</Text>}
        {confirm.titles.slice(0, 5).map(title => (
          <Text size="caption" wrap="truncate-end">{title}</Text>
        ))}
        {confirm.titles.length > 5 && <Text size="caption" dimColor>and {confirm.titles.length - 5} more</Text>}
      </Box>
      {confirm.error && <Text color="error">{confirm.error}</Text>}
      <Box gap={1}>
        {picked.length > 0 && (
          <Button key="confirm" variant="primary" label={confirm.warnings.length ? 'Force promotion' : 'Confirm'} onPress={() => act.confirm()} />
        )}
        <Button key="cancel" label="Cancel" onPress={() => act.cancel()} />
      </Box>
    </Box>
  )
}

function promotionLine(ui: UI, promotion: Promotion, act: Actions) {
  const { Box, Text, Button } = ui
  const step: Step =
    promotion.state === 'pending' ? 'running' : promotion.state === 'failed' ? 'failed' : 'ok'
  const head = {
    pending: 'Promoting to',
    succeeded: 'Promoted to',
    failed: 'Promotion failed to',
  }[promotion.state]

  return (
    <Box flexDirection="column">
      <Box alignItems="center" gap={1} flexWrap="wrap">
        {icon(ui, step)}
        <Text size="caption" weight="medium">{`${head} ${promotion.targets.map(target => target.name).join(', ')}`}</Text>
        {promotion.state !== 'pending' && (
          <Button key="dismiss" plain dimColor label="Close" onPress={() => act.dismiss()} />
        )}
      </Box>
      {promotion.error && <Text size="caption" color="error">{promotion.error}</Text>}
    </Box>
  )
}

/** Above the prompt: this computer, the session's pull requests, then each app of the pipeline. */
export function band(ui: UI, data: Data, act: Actions) {
  const { Box, Text } = ui
  const { local, pulls, view, confirm, promotion, note } = data
  const rows: Row[] = [
    ...(local ? [localRow(ui, local, data.server, act)] : []),
    ...pulls.map(pull => pullRow(ui, pull, data, act)),
    ...STAGES.flatMap(stage => view?.cards.filter(card => card.stage === stage) ?? []).map(card =>
      appRow(ui, card, data, act),
    ),
  ]
  // One name column for all rows, so that what follows lines up.
  const nameWidth = Math.min(24, Math.max(5, ...rows.map(row => row.name.length))) + 1

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={LINE} backgroundColor={CARD} paddingX={1}>
      {confirm ? (
        confirmBox(ui, confirm, act)
      ) : (
        <Box flexDirection="column" rowGap="xs">
          {note && <Text size="caption" color="error" wrap="truncate-end">{note}</Text>}
          {promotion && promotionLine(ui, promotion, act)}
          {rows.map(row => line(ui, row, nameWidth))}
          {data.pipeline && !view && <Text size="caption" dimColor>Reading Heroku…</Text>}
        </Box>
      )}
    </Box>
  )
}
