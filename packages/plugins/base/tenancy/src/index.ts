import { Audit } from '@qualy/audit-contract/plugin'
import { Plugin } from '@qualy/plugin-kit'
import { Cli } from '@qualy/plugin-kit/cli'
import { Db } from '@qualy/plugin-database/plugin'
import { tenancyActions } from './actions.ts'
import { entities } from './db/entities.ts'

// The tenants of a deployment: made, opened, limited, closed and, while
// nobody has used them, deleted.
//
// Commands and nothing else. There is no page, no endpoint and no permission
// for any of this, so no account of any tenant could come to reach
// another: whoever may run a command on the machine is who looks after them
// (docs/architecture/tenancy.md).

const module = () => import('./cli/commands.ts')

const plugin = Plugin.define(
  '@qualy/plugin-tenancy',
  {
    dependsOn: [
      '@qualy/plugin-allowances',
      '@qualy/plugin-audit',
      '@qualy/plugin-auth',
      '@qualy/plugin-database',
      '@qualy/plugin-org',
      '@qualy/plugin-rbac',
    ],
  },
  Db.entities([...entities]),
  Audit.actions('tenancy', tenancyActions),
  ...(
    [
      ['list', 'every tenant: its address, whether it is open, and what it uses', 'listing'],
      ['show', 'one tenant, its limits and its system account', 'showing'],
      ['create', 'make a tenant; nobody can sign in before it is opened', 'creating'],
      ['enable', 'open a tenant, and give a link for the first password', 'enabling'],
      ['disable', 'close a tenant at once; nothing of it is lost', 'disabling'],
      ['set', 'change its name, its address, how long it is open and its limits', 'setting'],
      ['reset', 'count anew what it has used', 'resetting'],
      ['admin', 'a new link for the system account, or another address for it', 'appointing'],
      ['delete', 'take away a tenant nobody has used', 'deleting'],
      ['log', 'what was done to the tenants, and by whom', 'logging'],
    ] as const
  ).map(([name, summary, run]) =>
    Cli.command({
      namespace: 'tenant',
      name,
      summary,
      context: 'runtime',
      load: async () => ({ run: (await module())[run] }),
    }),
  ),
)

export default plugin
