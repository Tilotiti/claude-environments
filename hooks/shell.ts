import type { EngineInterface } from 'claude-code'

/**
 * A command's output; rejects when it is missing or fails. The desktop app may
 * start Claude without Homebrew or Docker in PATH.
 */
export async function sh(
  $: EngineInterface,
  bin: 'heroku' | 'gh' | 'git' | 'docker' | 'symfony' | 'open',
  args: string[],
  cwd?: string,
  timeoutMs?: number,
) {
  const paths = [bin, `/opt/homebrew/bin/${bin}`, `/usr/local/bin/${bin}`]
  if (bin === 'docker') paths.push(`${await $.env.get('HOME')}/.docker/bin/docker`)
  let failure: unknown
  for (const path of paths) {
    let ran
    try {
      ran = await $.process.run([path, ...args], { ...(cwd ? { cwd } : {}), timeoutMs })
    } catch (error) {
      failure = error
      continue
    }
    if (ran.exitCode !== 0) throw new Error(ran.stderr.trim() || `${bin} failed`)

    return ran.stdout
  }
  throw failure
}
