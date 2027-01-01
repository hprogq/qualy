import { Effect } from 'effect'
import { Metering } from '@qualy/allowance-contract/plugin'
import { Plugin } from '@qualy/plugin-kit'
import { Api } from '@qualy/api-kit/plugin'
import { storageContentApiGroup } from './api.ts'
import { storageContentApiHandlers } from './server/content-api.ts'
import { Cli } from '@qualy/plugin-kit/cli'
import { Db } from '@qualy/plugin-database/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { entities } from './db/entities.ts'
import { Storage } from './plugin.ts'
import { PersonalFiles } from './content.ts'
import { config, serviceLayer, Storage as StorageService } from './server/index.ts'
import { PERSONAL_BYTES, personalMeter, TENANT_BYTES, tenantMeter } from './server/quota.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// Storage as a description: two tables, the channel providers declare
// themselves through, and the service that decides what an attachment is.
//
// Where the bytes actually go is not here and must not become here. A
// deployment installs a provider plugin - a disk, a bucket - and this plugin
// never learns what either of them is beyond the code it was told to write to.

const plugin = Plugin.define(
  '@qualy/plugin-storage',
  { dependsOn: ['@qualy/plugin-allowances', '@qualy/plugin-database'], config },
  Db.entities(entities),
  Storage.provider,
  Storage.readContextProvider,
  Api.group(storageContentApiGroup, storageContentApiHandlers),
  Plugin.layer(serviceLayer),
  // what lies in somebody's personal space is theirs to open, wherever it is shown
  Storage.readContext(
    PersonalFiles,
    Effect.map(StorageService, (storage) => ({
      authorize: ({ principal, attachmentIds }) =>
        Effect.map(storage.metadataMany({ tenantId: principal.tenantId, attachmentIds }), (files) =>
          files.flatMap((file) =>
            file.personal && file.ownerUserId === principal.userId ? [file.id] : [],
          ),
        ),
    })),
  ),
  Metering.meter({
    code: TENANT_BYTES,
    of: 'tenant',
    option: 'storage',
    name: text(m.meter_tenant),
    unit: 'bytes',
    bind: tenantMeter,
  }),
  Metering.meter({
    code: PERSONAL_BYTES,
    of: 'person',
    option: 'personal-space',
    name: text(m.meter_personal),
    unit: 'bytes',
    bind: personalMeter,
  }),
  // what a backup fetches of the attachments, each at the version it
  // completed with; run by an operator, never by the serving process
  Cli.command({
    namespace: 'storage',
    name: 'export',
    summary: 'write every attachment, as it completed, into a directory for a backup',
    context: 'runtime',
    load: () => import('./cli/export.ts'),
  }),
)

export default plugin
