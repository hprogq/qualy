import { Layer } from 'effect'
import { Plugin } from '@qualy/plugin-kit'
import { Cli } from '@qualy/plugin-kit/cli'
import { Db } from '@qualy/plugin-database/plugin'
import { entities } from './db/entities.ts'
import { runnerLayer } from './server/runner.ts'
import { tasksLayer } from './server/service.ts'

// Work that outlives the request it came from, as a description: the table it
// is written down in, the service it is left with and offered to be done
// through, and the loops that see to it. What any of it is, only the plugin
// that left it knows.

const plugin = Plugin.define(
  '@qualy/plugin-tasks',
  { dependsOn: ['@qualy/plugin-database'] },
  // whose work it is: that of an institution that is closed waits
  Db.entities([...entities], { dependsOn: ['@qualy/plugin-org'] }),
  Cli.command({
    namespace: 'tasks',
    name: 'status',
    summary: 'count the background work that waits, runs and was given up',
    context: 'runtime',
    load: () => import('./status-command.ts'),
  }),
  Plugin.layer(runnerLayer.pipe(Layer.provideMerge(tasksLayer))),
)

export default plugin
