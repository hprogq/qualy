import { useState } from 'react'
import { useList } from '@qualy/web-i18n'
import type { FieldDraft } from '../../../editor/draft/shape.ts'
import { acceptOf, FILE_KINDS, kindsOf, unwritableTokens } from '../../../../file-kinds.ts'
import { Chips, Ends, Further, Labelled, Line } from './parts.tsx'
import * as m from '#messages'

const ANY = 'any'

/** how many files, how large each may be, and of which kinds */
export function FileLimits({
  field: { maxCount, maxSizeMb, accept },
  onChange,
}: {
  field: FieldDraft
  onChange: (next: Partial<FieldDraft>) => void
}) {
  const listed = useList()
  const { picked, rest } = kindsOf(accept.split(','))
  const [other, setOther] = useState(rest.join(', '))
  const write = (kinds: readonly string[], more: string) =>
    onChange({ accept: acceptOf(kinds, more).join(', ') })
  const unread = unwritableTokens(other)
  return (
    <>
      <Labelled name={m.setup_fileLimits()}>
        <Ends
          stacked
          numeric="decimal"
          accepts={/^\d{0,4}(\.\d{0,2})?$/}
          ends={[
            {
              name: m.items_fieldMaxCount(),
              value: maxCount,
              hint: '1',
              wrong: maxCount.trim() !== '' && !/^[1-9]\d*$/.test(maxCount.trim()),
              onChange: (next) => onChange({ maxCount: next }),
            },
            {
              name: m.items_fieldMaxSize(),
              value: maxSizeMb,
              hint: m.items_anyValue(),
              onChange: (next) => onChange({ maxSizeMb: next }),
            },
          ]}
        />
      </Labelled>
      <Labelled name={m.items_fieldAccept()}>
        <Chips
          chips={[
            { value: ANY, name: m.items_acceptAnyTile(), on: accept.trim() === '' },
            ...FILE_KINDS.map((kind) => ({
              value: kind.id,
              name: kind.name({}),
              on: picked.includes(kind.id),
            })),
          ]}
          onTurn={(value) => {
            if (value === ANY) {
              setOther('')
              onChange({ accept: '' })
              return
            }
            write(
              picked.includes(value) ? picked.filter((one) => one !== value) : [...picked, value],
              other,
            )
          }}
        />
      </Labelled>
      <Further name={m.items_acceptOther()} open={rest.length > 0}>
        <Labelled
          name={m.setup_fileOther()}
          single
          wrong={unread.length > 0}
          sub={
            unread.length > 0
              ? m.items_acceptUnwritable({ tokens: listed(unread) })
              : m.setup_fileOtherSays()
          }
        >
          <Line
            code
            wrong={unread.length > 0}
            value={other}
            most={500}
            hint={m.setup_fileOtherHint()}
            onChange={(next) => {
              setOther(next)
              write(picked, next)
            }}
          />
        </Labelled>
      </Further>
    </>
  )
}
