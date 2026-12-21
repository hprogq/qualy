'use client'

import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@qualy/web-runtime/query'
import { PageLink, useApiQuery } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ItemOriginContext } from '@qualy/plugin-assessment/surfaces'
import { assistApi } from './api.ts'
import * as m from '#messages'

// Read-only provenance strip shown above the tabs of an existing question when
// it was adopted from an AI-drafted candidate under the tenant's active model
// generation. Renders nothing for ordinary questions or once AI assist is off.

const styles = stylex.create({
  strip: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingInline: 14,
    paddingBlock: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.surfaceInset,
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  text: { margin: 0 },
})

export default function ItemOriginBanner({ context }: { context: ItemOriginContext }) {
  const { batchId, itemId } = context
  const query = useApiQuery(assistApi)
  const result = useQuery({
    ...query.assist.getItemProvenance.queryOptions({ params: { batchId, itemId } }),
    retry: false,
  })
  const provenance = result.data?.provenance ?? null
  if (provenance === null) return null

  return (
    <div {...stylex.props(styles.strip)} data-testid="assist-item-origin">
      <p {...stylex.props(styles.text)}>
        {provenance.baseRevision !== null
          ? m.origin_adoptedFrom({
              baseRevision: provenance.baseRevision,
              adoptedRevision: provenance.adoptedRevision,
            })
          : m.origin_adoptedLegacy({ adoptedRevision: provenance.adoptedRevision })}
      </p>
      <PageLink
        page="assessment-assist/item-proposals"
        params={{ batchId }}
        search={{ run: provenance.runId }}
      >
        {m.editor_viewRun()}
      </PageLink>
    </div>
  )
}
