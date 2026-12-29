import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FootSpace, HandWaits, ToldNote } from '@qualy/ui/folio'
import { Pager } from '@qualy/ui/pager'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import type { Dictionary, DictionaryEdition } from '../../api.ts'
import { Bar, Columns, Work } from '../../charter/Bar.tsx'
import { editionName } from '../../kit/edition-name.ts'
import { EditionsList } from '../../kit/EditionsList.tsx'
import { Facts } from '../../kit/Facts.tsx'
import { PAGE } from '../reads.ts'
import { Changes } from './Changes.tsx'
import { before, editionsIn, useComparison } from './use-comparison.ts'
import * as m from '#messages'

// The editions of a dictionary, the newest first, and what is otherwise in
// each than in the one before it.

const styles = stylex.create({
  note: { padding: '14px 28px 10px' },
  none: {
    margin: 0,
    paddingBlock: 28,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    color: tokens.surfaceMutedForeground,
  },
})

/** what is otherwise in one edition, with the pages of it at the foot */
export function Comparison({
  dictionary,
  edition,
  foot,
}: {
  readonly dictionary: Dictionary
  readonly edition: DictionaryEdition
  /** lays out the changes and the pages of them */
  readonly foot: (changes: ReactNode, pages: ReactNode) => ReactNode
}) {
  const failure = useLoadFailure()
  const [page, setPage] = useState(1)
  const from = before(editionsIn(dictionary), edition)
  const { data, isError, error, refetch, isFetching } = useComparison(
    dictionary.id,
    from,
    edition,
    page,
  )
  const changes = ((): ReactNode => {
    if (from === undefined) return <p {...stylex.props(styles.none)}>{m.version_first()}</p>
    if (isError && data === undefined) {
      return (
        <LoadFailure
          size="section"
          failure={failure.of(error)}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      )
    }
    if (data === undefined) return <HandWaits end={false} />
    const same = data.total === 0 && edition.changes === 0
    return same ? (
      <p {...stylex.props(styles.none)}>{m.dictionary_sameAsBefore()}</p>
    ) : (
      <Changes comparison={data} />
    )
  })()
  return foot(
    changes,
    data !== undefined && data.total > PAGE && (
      <FolioFoot label={m.view_versions()}>
        <FootSpace />
        <Pager
          label={m.view_versions()}
          page={data.page}
          pageSize={PAGE}
          total={data.total}
          onPage={setPage}
        />
      </FolioFoot>
    ),
  )
}

/** how much of it is otherwise */
function Sums({
  dictionary,
  edition,
}: {
  readonly dictionary: Dictionary
  readonly edition: DictionaryEdition
}) {
  const { data } = useComparison(dictionary.id, before(editionsIn(dictionary), edition), edition, 1)
  if (data === undefined) return null
  const { changed, added, removed } = data
  return (
    <Facts
      facts={[
        ...(changed === 0 ? [] : [m.publish_changed({ count: changed })]),
        ...(added === 0 ? [] : [m.publish_added({ count: added })]),
        ...(removed === 0 ? [] : [m.publish_removed({ count: removed })]),
      ]}
    />
  )
}

export function EditionsPane({
  dictionary,
  onOpen,
  end,
}: {
  readonly dictionary: Dictionary
  /** opens the rows of one of them */
  readonly onOpen: (edition: DictionaryEdition) => void
  /** what may be done with the one nobody published yet */
  readonly end: ReactNode
}) {
  const editions = editionsIn(dictionary)
  const [chosen, setChosen] = useState<string | null>(null)
  const open = editions.find(({ id }) => id === chosen) ?? editions[0]
  const from = open === undefined ? undefined : before(editions, open)
  return (
    <Columns>
      <EditionsList
        editions={editions}
        current={dictionary.current?.id ?? null}
        open={open?.id}
        onPick={setChosen}
      />
      {open !== undefined && (
        <Comparison
          key={open.id}
          dictionary={dictionary}
          edition={open}
          foot={(changes, pages) => (
            <Work
              label={m.view_versions()}
              bar={
                <Bar
                  title={
                    from === undefined
                      ? editionName(open)
                      : m.version_againstNamed({ name: editionName(from) })
                  }
                  note={<Sums dictionary={dictionary} edition={open} />}
                >
                  <Button variant="outline" onClick={() => onOpen(open)}>
                    {m.dictionary_openRows()}
                  </Button>
                  {open.id === dictionary.draft?.id && end}
                </Bar>
              }
              foot={pages}
            >
              {open.id === dictionary.draft?.id &&
                from !== undefined &&
                dictionary.keeps &&
                dictionary.uses > 0 && (
                  <div {...stylex.props(styles.note)}>
                    <ToldNote>{m.dictionary_usesKeep()}</ToldNote>
                  </div>
                )}
              {changes}
            </Work>
          )}
        />
      )}
    </Columns>
  )
}
