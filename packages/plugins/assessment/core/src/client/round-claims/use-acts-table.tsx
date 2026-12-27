import { type ReactNode, useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList, useLocale } from '@qualy/web-i18n'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ClaimName } from '../claims/ClaimName.tsx'
import { spanWord, stepWord } from '../claims/words.ts'
import { Moment } from '@qualy/web-table/moment'
import { type Column, drawnOf, factsOf, shownOf } from '@qualy/web-table/column'
import { Marked } from '@qualy/web-table/marked'
import { type Part, PartDot } from '@qualy/web-table/part-bar'
import type { TablePlace } from '@qualy/web-table/place'
import type { ColumnWords } from '@qualy/web-table/use-column-words'
import { partsShown } from '@qualy/web-table/parts'
import { VERDICTS } from '../../round-claims/verdicts.ts'
import { changeWords } from './changed.ts'
import { isVerdict, VERDICT_TONE, VERDICT_WORD } from './standing.ts'
import type { RoundActDto, RoundActsDto, RoundClaims } from './use-round-claims.ts'
import * as m from '#messages'

// What reviewers did in a round, an act to each row: who, at which step, with
// which claim, what they said and what it came to.

const styles = stylex.create({
  by: {
    display: 'flex',
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'baseline',
    gap: 8,
    padding: 0,
    color: 'inherit',
    textAlign: 'start',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  name: { flexShrink: 0, fontWeight: 500 },
  small: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  beside: { marginInlineStart: 8 },
  quiet: { color: tokens.mutedForeground },
  verdict: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 9 },
  word: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
})

export function useActsTable({
  work,
  page,
  table,
  words,
  onOpen,
}: {
  work: RoundClaims
  page: RoundActsDto | undefined
  table: TablePlace
  words: ColumnWords
  onOpen: (act: RoundActDto) => void
}) {
  const { items } = work
  const listed = useList()
  const locale = useLocale()
  const all = useMemo((): readonly Column[] => {
    const unit = new Map((page?.units ?? []).map((one) => [one.id, one.name]))
    const doer = new Map((page?.doers ?? []).map((one) => [one.id, one.name]))
    const question = new Map(items.map((item) => [item.id, item.title]))
    return [
      {
        key: 'by',
        name: m.records_reviewer(),
        kind: 'reviewer',
        width: 182,
        stays: 'start',
        nameOf: (id) => doer.get(id) ?? id,
      },
      {
        key: 'item',
        name: m.records_question(),
        kind: 'question',
        width: 144,
        optional: 'shown',
        nameOf: (id) => question.get(id) ?? id,
      },
      {
        key: 'called',
        name: m.records_claim(),
        kind: 'claim',
        width: 164,
        optional: 'shown',
      },
      {
        key: 'opinion',
        name: m.records_opinion(),
        kind: 'text',
        width: 188,
        optional: 'shown',
      },
      {
        key: 'person',
        name: m.records_participant(),
        kind: 'person',
        width: 160,
        optional: 'shown',
        nameOf: (id) => unit.get(id) ?? id,
      },
      { key: 'done', name: m.records_done(), kind: 'moment', width: 142, optional: 'shown' },
      { key: 'step', name: m.records_at(), kind: 'state', width: 150, optional: 'hidden' },
      {
        key: 'moved',
        name: m.records_changes(),
        kind: 'state',
        width: 196,
        optional: 'hidden',
        nameOf: (said) => (said === 'yes' ? m.records_wasMoved : m.records_notMoved)(),
      },
      { key: 'took', name: m.records_took(), kind: 'span', width: 130, optional: 'hidden' },
      {
        key: 'verdict',
        name: m.records_verdict(),
        kind: 'state',
        width: 148,
        stays: 'end',
        nameOf: (said) => (isVerdict(said) ? VERDICT_WORD[said]() : said),
        sum: ({ filled, values }) =>
          filled === 0
            ? m.table_nothing()
            : m.records_passedShare({
                share: words.share(values.find(({ key }) => key === 'pass')?.many ?? 0, filled),
              }),
      },
    ]
  }, [page?.units, page?.doers, items, words])
  const shown = shownOf(all, table.fields)
  const columns = useMemo(
    () => drawnOf(all, shown),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, shown.join()],
  )
  const come = factsOf(page?.facts ?? [], 'verdict').values
  const chosen = table.filter['verdict']
  const verdictsChosen = Array.isArray(chosen) ? (chosen as readonly string[]) : []
  const parts: readonly Part[] | null =
    page === undefined
      ? null
      : partsShown(
          VERDICTS.map((verdict) => ({
            key: verdict,
            name: VERDICT_WORD[verdict](),
            tone: VERDICT_TONE[verdict],
            many: come.find((one) => one.key === verdict)?.many ?? 0,
          })),
          verdictsChosen,
        )
  const sought = table.search
  return {
    all,
    columns,
    shown,
    parts,
    verdictsChosen,
    cell: (row: RoundActDto, column: Column): ReactNode => {
      const at = row.step === null ? null : stepWord(row.step, listed)
      switch (column.key) {
        case 'by':
          return (
            <button
              type="button"
              data-testid="open-act"
              onClick={() => onOpen(row)}
              {...stylex.props(styles.by)}
            >
              <span {...stylex.props(styles.name)}>
                <Marked text={row.by?.name ?? m.records_nobody()} sought={sought} />
              </span>
              {!shown.includes('step') && <span {...stylex.props(styles.small)}>{at}</span>}
            </button>
          )
        case 'item':
          return <Marked text={row.itemTitle} sought={sought} />
        case 'called':
          return <ClaimName name={row.name} question={row.itemTitle} />
        case 'opinion':
          return (
            <Marked
              text={[row.reason, row.comment]
                .filter((one): one is string => one !== null && one.trim() !== '')
                .join(m.queue_colon())}
              sought={sought}
            />
          )
        case 'person':
          return (
            <>
              <Marked text={row.participantName} sought={sought} />
              {row.unitName !== null && (
                <span {...stylex.props(styles.small, styles.beside)}>{row.unitName}</span>
              )}
            </>
          )
        case 'done':
          return (
            <span {...stylex.props(styles.quiet)}>
              <Moment at={row.at} />
            </span>
          )
        case 'step':
          return at
        case 'moved':
          return row.change === null ? null : listed(changeWords(row.change, locale))
        case 'took':
          return row.took === null ? null : spanWord(row.took)
        case 'verdict':
          return (
            <span data-verdict={row.verdict} {...stylex.props(styles.verdict)}>
              <PartDot tone={VERDICT_TONE[row.verdict]} />
              <span {...stylex.props(styles.word)}>{VERDICT_WORD[row.verdict]()}</span>
              {row.change !== null && row.verdict !== 'anew' && (
                <span {...stylex.props(styles.small)}>{m.claims_adjusted()}</span>
              )}
            </span>
          )
        default:
          return null
      }
    },
  }
}
