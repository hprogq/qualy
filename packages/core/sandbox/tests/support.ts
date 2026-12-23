import { onTestFinished } from 'vitest'
import type { SandboxOptions } from '../src/server/index.ts'
import { openSandbox as open } from '../src/testkit.ts'

const brought = (name: string): string => new URL(`./brought/${name}.ts`, import.meta.url).href

const MODULES: ReadonlyMap<string, string> = new Map([
  ['@test/plugin', brought('plugin')],
  ['@test/nothing', brought('nothing')],
])

/** a sandbox with the plugins above and somebody who asks it, both for as long as the test */
export const openSandbox = async (options: Partial<SandboxOptions> = {}) => {
  const opened = await open({ modules: MODULES, ...options })
  onTestFinished(opened.close)
  return opened
}
