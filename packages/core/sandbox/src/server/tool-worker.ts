/** Uses the tools of plugins, whichever one a request names. */

import type { Json, SandboxModule } from '../module.ts'
import { Refused, attend } from './attend.ts'

export interface ToolRequest {
  /** the plugin's `./sandbox`, found by the process this one is of */
  readonly module: string
  readonly request: Json
}

attend<ToolRequest>(async ({ module, request }, say) => {
  const { default: brought } = (await import(module)) as { default: SandboxModule }
  if (brought.tool === undefined) throw new Refused('the plugin has no tool')
  const tool = await brought.tool()
  say(await tool(request))
})
