import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { HandWaits, ToldNote } from '@qualy/ui/folio'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type Charter, type Edition } from '../api.ts'
import { editionName } from '../kit/edition-name.ts'
import { EditionsList } from '../kit/EditionsList.tsx'
import { Facts } from '../kit/Facts.tsx'
import { Bar, Columns, Work } from './Bar.tsx'
import { ChangeRow } from './ChangeRow.tsx'
import { sumsOf } from './change-sums.ts'
import { comparisonRead } from './reads.ts'
import { isUnread } from './standing.ts'
import * as m from '#messages'

// The versions of a charter, the newest first, and what each says otherwise
// than the one before it.

const styles = stylex.create({
  note: { padding: '14px 28px 10px' },
  none: { margin: 0, paddingBlock: 28, paddingInline: 28, color: tokens.surfaceMutedForeground },
})

type Which = 'changed' | 'all'

function Comparison({
  charter,
  of,
  before,
  onOpen,
  onPublish,
}: {
  readonly charter: Charter
  readonly of: Edition
  readonly before: Edition | undefined
  readonly onOpen: () => void
  readonly onPublish?: (() => void) | undefined
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const [which, setWhich] = useState<Which>('changed')
  // nobody knows what it says before its file has been read
  const unread = isUnread(of)
  const { data, isError, error, refetch, isFetching } = useQuery({
    ...query.compareCharterEditions.queryOptions(
      comparisonRead(charter.id, { from: before?.id ?? '', to: of.id, all: which === 'all' }),
    ),
    enabled: before !== undefined && !unread,
    // the lines that are there stay until the others are
    placeholderData: (known) => known,
  })
  const changes = data?.changes ?? []
  const { changed, added, removed } = sumsOf(changes)
  const affected = changes.some(
    ({ uses, how }) => uses > 0 && (how === 'changed' || how === 'removed'),
  )
  const same = changed + added + removed === 0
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
          note={
            data !== undefined && (
              <Facts
                facts={[
                  ...(changed === 0 ? [] : [m.publish_clausesChanged({ count: changed })]),
                  ...(added === 0 ? [] : [m.publish_clausesAdded({ count: added })]),
                  ...(removed === 0 ? [] : [m.publish_clausesRemoved({ count: removed })]),
                ]}
              />
            )
          }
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
      {unread ? (
        <p {...stylex.props(styles.none)}>{m.version_unread()}</p>
      ) : before === undefined ? (
        <p {...stylex.props(styles.none)}>{m.version_first()}</p>
      ) : isError && data === undefined ? (
        <LoadFailure
          size="section"
          failure={failure.of(error)}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : data === undefined ? (
        <HandWaits end={false} />
      ) : (
        <>
          {onPublish !== undefined && affected && (
            <div {...stylex.props(styles.note)}>
              <ToldNote>{m.version_usesNote()}</ToldNote>
            </div>
          )}
          {same && <p {...stylex.props(styles.none)}>{m.version_same()}</p>}
          {changes.map(({ key, how, was, now }) => (
            <ChangeRow key={`${how} ${key}`} how={how} was={was} now={now} />
          ))}
        </>
      )}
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
          before={editions.find(({ number }) => number < open.number)}
          onOpen={() => onOpen(open)}
          {...(open.id === draft?.id && onPublish !== undefined ? { onPublish } : {})}
        />
      )}
    </Columns>
  )
}
