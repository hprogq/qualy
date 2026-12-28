import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { DownloadIcon } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { FolioKey } from '@qualy/ui/folio'
import { Effect, Stream } from 'effect'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { dayKeyOf } from '@qualy/ui/instant'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useApi, useApiMutation, useApiQuery, useDocumentNow } from '@qualy/web-runtime'
import { filterText } from '@qualy/web-table/place'
import { auditApi } from './api.ts'
import { SIGN_INS } from './reads.ts'
import type { TrailState } from './use-trail.ts'
import * as m from '#messages'

const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const styles = stylex.create({
  box: { display: 'flex', flexDirection: 'column', gap: 14 },
  name: { fontWeight: 600 },
  under: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  tick: { display: 'flex', minHeight: 28, alignItems: 'center', gap: 10, cursor: 'pointer' },
  acts: { display: 'flex', justifyContent: 'flex-end' },
})

/** takes out what is listed as a workbook, which is written down like anything else that is done */
export function ExportKey({
  trail: { place, zone },
  title,
  total,
}: {
  trail: TrailState
  title: string
  total: number
}) {
  const api = useApi(auditApi)
  const query = useApiQuery(auditApi)
  const queryClient = useQueryClient()
  const now = useDocumentNow()
  const [open, setOpen] = useState(false)
  const [sources, setSources] = useState(true)
  const signIns = place.view === SIGN_INS
  const take = useApiMutation({
    mutationFn: () => {
      const { search, filter } = place.table
      const text = filterText(filter)
      return api.audit
        .exportAudit({
          payload: {
            ledger: signIns ? 'sign-ins' : 'acts',
            zone,
            ...(place.from === '' ? {} : { from: place.from, to: place.to }),
            ...(signIns || place.view === '' ? {} : { area: place.view }),
            ...(search.trim() === '' ? {} : { search: search.trim() }),
            ...(text === '' ? {} : { filter: text }),
            sources,
          },
        })
        .pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type: SHEET })),
        )
    },
    onSuccess: async (content) => {
      downloadFile({
        filename: fileNameOf([m.events_title(), title, dayKeyOf(now, zone)], '.xlsx'),
        content,
        type: SHEET,
      })
      setOpen(false)
      await queryClient.invalidateQueries({ queryKey: query.audit.key() })
    },
  })
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FolioKey
          worded
          variant="outline"
          disabled={total === 0}
          data-testid="trail-export"
          icon={DownloadIcon}
          label={m.export_key()}
        />
      </PopoverTrigger>
      <PopoverContent align="end" width={300}>
        <div {...stylex.props(styles.box)}>
          <div>
            <div {...stylex.props(styles.name)}>{m.export_title()}</div>
            <div {...stylex.props(styles.under)}>{m.export_hint({ count: total })}</div>
          </div>
          <label {...stylex.props(styles.tick)}>
            <Checkbox checked={sources} onCheckedChange={(next) => setSources(next === true)} />
            {signIns ? m.export_sources() : m.export_address()}
          </label>
          <div {...stylex.props(styles.acts)}>
            <Button
              data-testid="trail-export-take"
              disabled={take.isPending}
              onClick={() => take.mutate()}
            >
              {m.export_take()}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
