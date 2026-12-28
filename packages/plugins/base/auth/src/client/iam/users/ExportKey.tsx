import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { DownloadIcon } from 'lucide-react'
import { FolioKey } from '@qualy/ui/folio'
import { Effect, Stream } from 'effect'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { dayKeyOf } from '@qualy/ui/instant'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useApi, useApiMutation, useDocumentNow } from '@qualy/web-runtime'
import { useReaderZone } from '@qualy/web-runtime/when'
import type { EXPORTED } from '../../../api/people.ts'
import { authApi } from '../../api.ts'
import { type PeoplePlace, peopleRead } from './reads.ts'
import * as m from '#messages'

const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

type Said = (typeof EXPORTED)[number]
const PARTS: readonly { readonly key: Said; readonly name: () => string }[] = [
  { key: 'email', name: () => m.users_email() },
  { key: 'type', name: () => m.field_userType() },
  { key: 'unit', name: () => m.export_unit() },
  { key: 'roles', name: () => m.users_roles() },
  { key: 'last', name: () => m.users_lastSignIn() },
  { key: 'state', name: () => m.users_columnStatus() },
]

const styles = stylex.create({
  box: { display: 'flex', flexDirection: 'column', gap: 14 },
  name: { fontWeight: 600 },
  under: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  tick: {
    display: 'flex',
    minHeight: 34,
    alignItems: 'center',
    gap: 10,
    fontSize: 14,
    cursor: 'pointer',
  },
  still: { cursor: 'default' },
  acts: { display: 'flex', justifyContent: 'flex-end' },
})

/** takes out whom the list shows as a workbook, with as much of each as is ticked */
export function ExportKey({
  place,
  title,
  total,
  narrowed,
  onTaken,
}: {
  place: PeoplePlace
  title: string
  total: number
  narrowed: boolean
  onTaken: () => Promise<unknown>
}) {
  const api = useApi(authApi)
  const now = useDocumentNow()
  const zone = useReaderZone()
  const number = useTerm(authTerms.businessNumber)
  const [open, setOpen] = useState(false)
  // a mailbox is somebody's own, and goes out only when it is asked for
  const [left, setLeft] = useState<ReadonlySet<Said>>(new Set(['email']))
  const take = useApiMutation({
    mutationFn: () => {
      const { page: _, limit: __, ...asked } = peopleRead(place, '').query
      return api.identity
        .exportPeople({
          payload: {
            ...asked,
            says: PARTS.flatMap(({ key }) => (left.has(key) ? [] : [key])),
            zone,
          },
        })
        .pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type: SHEET })),
        )
    },
    onSuccess: async (content) => {
      downloadFile({
        filename: fileNameOf([m.users_title(), title, dayKeyOf(now, zone)], '.xlsx'),
        content,
        type: SHEET,
      })
      setOpen(false)
      await onTaken()
    },
  })
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FolioKey
          variant="outline"
          disabled={total === 0}
          data-testid="people-export"
          icon={DownloadIcon}
          label={m.export_key()}
        />
      </PopoverTrigger>
      <PopoverContent align="end" width={300}>
        <div {...stylex.props(styles.box)}>
          <div>
            <div {...stylex.props(styles.name)}>{m.export_title()}</div>
            <div {...stylex.props(styles.under)}>
              {narrowed ? m.export_some({ count: total }) : m.export_all({ count: total })}
            </div>
          </div>
          <div>
            <label {...stylex.props(styles.tick, styles.still)}>
              <Checkbox checked disabled />
              {m.export_who({ number })}
            </label>
            {PARTS.map(({ key, name }) => (
              <label key={key} {...stylex.props(styles.tick)}>
                <Checkbox
                  checked={!left.has(key)}
                  onCheckedChange={(next) => {
                    const without = new Set(left)
                    if (next === true) without.delete(key)
                    else without.add(key)
                    setLeft(without)
                  }}
                />
                {name()}
              </label>
            ))}
          </div>
          <div {...stylex.props(styles.acts)}>
            <Button
              data-testid="people-export-take"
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
