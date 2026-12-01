// What the band draws. No `$` here: the hook hands in the surface's elements,
// the data and what a press does.
import type { Holder, Local, ServerAction } from '../types'
import { problemsOf } from './parse'
import { GIVE, OPEN, START, STOP, TAKE, group, line, plural } from './style'
import type { Row, UI } from './style'

export type Actions = {
  open: (url: string) => unknown
  openFolder: () => unknown
  start: () => unknown
  stop: () => unknown
  giveErrors: () => unknown
  /** Asks before stopping the server that holds the port. */
  askTakeOver: (holder: Holder) => unknown
  takeOver: () => unknown
  cancel: () => unknown
}

const PENDING = { starting: 'Starting…', stopping: 'Stopping…' }

function serverRow(ui: UI, here: NonNullable<Local>, server: ServerAction, act: Actions): Row {
  const { Button } = ui
  const { site, git, errors, holder } = here
  const isUp = site.state === 'running'
  const held = !isUp && !server.pending ? holder : null
  // While it starts, what is missing is what the script has yet to do.
  const problems = server.pending === 'starting' ? [] : problemsOf(here)

  return {
    key: 'server',
    name: 'Server',
    onName: act.openFolder,
    state: server.pending ? 'running' : isUp ? (problems.length ? 'warning' : 'ok') : server.note || held ? 'warning' : 'waiting',
    facts: [
      server.pending && { text: PENDING[server.pending], tone: 'warning' },
      !!server.note && { text: server.note, tone: 'warning' },
      held && { text: `port ${held.port} used by ${held.name}`, tone: 'warning' },
      !server.pending && !held && { text: site.state === 'running' ? new URL(site.url).host : 'stopped' },
      ...problems.map(text => ({ text, tone: 'warning' as const })),
      git && git.unpushed > 0 && { text: `${git.unpushed} to push`, tone: 'warning' },
      git && git.changed > 0 && { text: plural(git.changed, 'changed file', 'changed files') },
    ],
    // The same order on every row: “Open” ends it, as in the pipeline's rows.
    actions: [
      errors.last.length > 0 && <Button key="give-errors" plain dimColor label={`${GIVE}Errors`} onPress={() => act.giveErrors()} />,
      isUp && !server.pending && <Button key="stop" plain label={`${STOP}Stop`} onPress={() => act.stop()} />,
      held?.path && <Button key="take-over" plain label={`${TAKE}Take over`} onPress={() => act.askTakeOver(held)} />,
      !isUp && !server.pending && !held?.path && <Button key="start" plain label={`${START}Start`} onPress={() => act.start()} />,
      site.state === 'running' && <Button key="open-site" plain label={`${OPEN}Open`} onPress={() => act.open(site.url)} />,
    ],
  }
}

function confirmTakeOver(ui: UI, holder: Holder, act: Actions) {
  const { Box, Text, Button } = ui

  return (
    <Box justifyContent="space-between" alignItems="center" gap={1} flexWrap="wrap">
      <Text size="caption" weight="medium">{`Stop the server of ${holder.name} and start yours?`}</Text>
      <Box gap={1} alignItems="center">
        <Button key="cancel" plain label="Cancel" onPress={() => act.cancel()} />
        <Button key="confirm" variant="primary" label={`${TAKE}Take over`} onPress={() => act.takeOver()} />
      </Box>
    </Box>
  )
}

export function band(ui: UI, local: NonNullable<Local>, server: ServerAction, taking: Holder | null, act: Actions) {
  return group(
    ui,
    'local',
    'Local',
    taking ? confirmTakeOver(ui, taking, act) : line(ui, serverRow(ui, local, server, act)),
  )
}
