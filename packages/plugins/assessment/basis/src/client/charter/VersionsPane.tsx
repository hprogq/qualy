import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { ToldNote } from '@qualy/ui/folio'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import type { Charter, Edition } from '../api.ts'
import { editionName } from '../kit/edition-name.ts'
import { EditionsList } from '../kit/EditionsList.tsx'
import { Facts } from '../kit/Facts.tsx'
import { Bar, Columns, Work } from './Bar.tsx'
import { ComparedClauses } from './ComparedClauses.tsx'
import { useCompared } from './use-compared.ts'
import * as m from '#messages'

// The versions of a charter, the newest first, and what each says otherwise
// than the one before it.

const styles = stylex.create({
  note: { padding: '14px 28px 10px' },
})

type Which = 'changed' | 'all'

function Comparison({
  charter,
  of,
  onOpen,
  onPublish,
}: {
  readonly charter: Charter
  readonly of: Edition
  readonly onOpen: () => void
  readonly onPublish?: (() => void) | undefined
}) {
  const [which, setWhich] = useState<Which>('changed')
  const compared = useCompared(charter, of, which === 'all')
  const { before, unread, read, sums } = compared
  const affected = read.data?.changes.some(
    ({ uses, how }) => uses > 0 && (how === 'changed' || how === 'removed'),
  )
  return (
    <Work
      label={m.view_versions()}
      bar={
        <Bar
          title={
            before === undefined
              ? editionName(of)
              : m.version_againstNamed({ name: editionName(before) })
          }
          note={sums.length > 0 && <Facts facts={sums} />}
        >
          {before !== undefined && !unread && (
            <ToggleGroup
              aria-label={m.version_which()}
              size="line"
              shape="field"
              value={which}
              onValueChange={(next) => next !== '' && setWhich(next as Which)}
            >
              <ToggleGroupItem value="changed">{m.version_onlyChanged()}</ToggleGroupItem>
              <ToggleGroupItem value="all">{m.version_all()}</ToggleGroupItem>
            </ToggleGroup>
          )}
          <Button variant="outline" onClick={onOpen}>
            {m.version_open()}
          </Button>
          {onPublish !== undefined && <Button onClick={onPublish}>{m.act_publish()}</Button>}
        </Bar>
      }
    >
      <ComparedClauses of={compared}>
        {onPublish !== undefined && affected === true && (
          <div {...stylex.props(styles.note)}>
            <ToldNote>{m.version_usesNote()}</ToldNote>
          </div>
        )}
      </ComparedClauses>
    </Work>
  )
}

export function VersionsPane({
  charter,
  onOpen,
  onPublish,
}: {
  readonly charter: Charter
  /** opens the clauses of one of them */
  readonly onOpen: (edition: Edition) => void
  readonly onPublish?: (() => void) | undefined
}) {
  const { withdrawn, editions, current, draft } = charter
  const [chosen, setChosen] = useState<string | null>(null)
  const open = editions.find(({ id }) => id === chosen) ?? editions[0]
  return (
    <Columns>
      <EditionsList
        editions={editions}
        current={withdrawn ? null : (current?.id ?? null)}
        open={open?.id}
        onPick={setChosen}
      />
      {open !== undefined && (
        <Comparison
          key={open.id}
          charter={charter}
          of={open}
          onOpen={() => onOpen(open)}
          {...(open.id === draft?.id && onPublish !== undefined ? { onPublish } : {})}
        />
      )}
    </Columns>
  )
}
