import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { UploadIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { ContentsLine, ContentsList, HandWaits, ToldNote } from '@qualy/ui/folio'
import { bench } from '@qualy/ui/theme/bench.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { basisApi, type Charter, type Edition } from '../api.ts'
import { Tag } from '../kit/Tag.tsx'
import { useDay } from '../words/use-day.ts'
import { Bar, Columns, Work } from './Bar.tsx'
import { ChangeRow } from './ChangeRow.tsx'
import { sumsOf } from './change-sums.ts'
import { comparisonRead } from './reads.ts'
import { isUnread } from './standing.ts'
import * as m from '#messages'

// The versions of a charter, the newest first, and what each says otherwise
// than the one before it.

const styles = stylex.create({
  versions: {
    position: 'relative',
    zIndex: 2,
    display: 'flex',
    boxSizing: 'border-box',
    width: 292,
    flexShrink: 0,
    flexDirection: 'column',
    backgroundColor: tokens.surfaceInset,
    '::after': {
      content: '""',
      position: 'absolute',
      zIndex: -1,
      insetBlock: 0,
      insetInlineEnd: 0,
      width: 1,
      backgroundColor: bench.edge,
    },
  },
  note: { padding: '14px 24px 10px' },
  uses: {
    alignSelf: 'start',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    whiteSpace: 'nowrap',
  },
  none: { margin: 0, paddingBlock: 28, paddingInline: 24, color: tokens.surfaceMutedForeground },
})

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
  // nobody knows what it says before its file has been read
  const unread = isUnread(of)
  const { data, isError, error, refetch, isFetching } = useQuery({
    ...query.compareCharterEditions.queryOptions(
      comparisonRead(charter.id, before?.id ?? '', of.id),
    ),
    enabled: before !== undefined && !unread,
  })
  const changes = data?.changes ?? []
  const { changed, added, removed } = sumsOf(changes)
  const affected = changes.reduce((sum, { uses, was }) => sum + (was === null ? 0 : uses), 0)
  return (
    <Work
      label={m.view_versions()}
      bar={
        <Bar
          title={
            before === undefined
              ? m.version_name({ number: of.number })
              : m.version_against({ number: before.number })
          }
          {...(data === undefined ? {} : { note: m.version_sums({ changed, added, removed }) })}
        >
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
      ) : changes.length === 0 ? (
        <p {...stylex.props(styles.none)}>{m.version_same()}</p>
      ) : (
        <>
          {onPublish !== undefined && affected > 0 && (
            <div {...stylex.props(styles.note)}>
              <ToldNote>{m.version_usesNote({ number: before.number })}</ToldNote>
            </div>
          )}
          {changes.map(({ key, was, now, uses }) => (
            <ChangeRow
              key={`${key}${was === null ? '+' : ''}`}
              was={was}
              now={now}
              end={
                <span {...stylex.props(styles.uses)}>
                  {uses > 0 && m.clause_uses({ count: uses })}
                </span>
              }
            />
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
  onUpload,
}: {
  readonly charter: Charter
  /** opens the clauses of one of them */
  readonly onOpen: (edition: Edition) => void
  readonly onPublish?: (() => void) | undefined
  /** brings in the file of the next one; missing where that may not be */
  readonly onUpload?: (() => void) | undefined
}) {
  const day = useDay()
  const when = useWhen()
  const { editions, current, draft } = charter
  const [chosen, setChosen] = useState<string | null>(null)
  const open = editions.find(({ id }) => id === chosen) ?? editions[0]
  const under = ({ effectiveOn, publishedAt, code }: Edition) =>
    [
      code,
      effectiveOn === null
        ? publishedAt === null
          ? null
          : m.version_publishedOn({ when: when.day(Date.parse(publishedAt)) })
        : m.version_effectiveOn({ when: day(effectiveOn) }),
    ]
      .filter((one) => one !== null)
      .join(m.words_and())
  return (
    <Columns>
      <section aria-label={m.view_versions()} {...stylex.props(styles.versions)}>
        <Bar work={false} title={m.view_versions()}>
          {onUpload !== undefined && (
            <Button size="sm" variant="outline" onClick={onUpload} data-testid="edition-upload">
              <UploadIcon aria-hidden />
              {m.edition_upload()}
            </Button>
          )}
        </Bar>
        <ContentsList label={m.view_versions()}>
          {editions.map((edition) => (
            <ContentsLine
              key={edition.id}
              id={edition.id}
              name={m.version_name({ number: edition.number })}
              under={under(edition)}
              {...(edition.id === draft?.id
                ? { mark: <Tag tone="due">{m.version_draft()}</Tag> }
                : edition.id === current?.id
                  ? { mark: <Tag tone="ok">{m.charter_current()}</Tag> }
                  : {})}
              chosen={edition.id === open?.id}
              onPick={() => setChosen(edition.id)}
            />
          ))}
        </ContentsList>
      </section>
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
