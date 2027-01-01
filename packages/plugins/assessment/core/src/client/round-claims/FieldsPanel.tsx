import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { isScaled, movedColumn } from '@qualy/table'
import { Bits } from '@qualy/web-table/bits'
import { type Column, type Facts, factsOf } from '@qualy/web-table/column'
import { stripOf } from '@qualy/web-table/drawing'
import { placeChange } from '@qualy/web-table/place'
import { scaleFacts } from '@qualy/web-table/scale-facts'
import type { ColumnWords } from '@qualy/web-table/use-column-words'
import { kindWord } from '@qualy/web-table/kind-words'
import type { ClaimsGo } from './use-claims-go.ts'
import type { RoundClaims } from './use-round-claims.ts'
import * as m from '#messages'

// What each field of a question holds over all of its claims: how many said
// anything, what was said and how often, or how it lies on its scale. A value
// leads to the claims that say it.

const styles = stylex.create({
  section: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 32,
    rowGap: 12,
    paddingBlock: 20,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  named: { flexGrow: 0, flexShrink: 0, flexBasis: { default: 168, [breakpoints.phone]: '100%' } },
  name: {
    margin: 0,
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 600,
    textWrap: 'var(--q-tidy-wrap)',
  },
  under: { fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  middle: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 320, [breakpoints.phone]: '100%' },
  },
  // ---- on a scale ----
  ticks: {
    position: 'relative',
    height: 38,
    marginBlockStart: 4,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  ticksLow: { height: 18 },
  tick: (left: string, back: string) => ({
    position: 'absolute',
    insetBlockStart: 0,
    insetInlineStart: left,
    transform: `translateX(${back})`,
    whiteSpace: 'nowrap',
  }),
  tickMid: { textAlign: 'center' },
  tickEnd: { textAlign: 'end' },
  tickName: { display: 'block', color: tokens.foreground },
  tickQuiet: { color: tokens.mutedForeground },
  // ---- by value ----
  value: {
    display: 'grid',
    boxSizing: 'border-box',
    width: 'calc(100% + 16px)',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    marginInline: -8,
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) 88px 48px 44px',
      [breakpoints.phone]: 'minmax(0, 1fr) 72px 44px 52px',
    },
    alignItems: 'center',
    columnGap: { default: 14, [breakpoints.phone]: 10 },
    paddingInline: 8,
    borderRadius: 7,
    fontSize: 14,
    textAlign: 'start',
  },
  leads: {
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  // the terms of one year differ at their end, so words go on below before they are cut
  valueName: {
    display: '-webkit-box',
    overflow: 'hidden',
    marginBlock: 5,
    lineHeight: '20px',
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
  },
  bar: { display: 'flex', height: 10, gap: 2 },
  piece: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    borderRadius: 1.5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 7%, ${tokens.surface})`,
  },
  pieceOn: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 42%, ${tokens.surface})` },
  many: { textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
  share: {
    fontSize: 13,
    textAlign: 'end',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  note: { margin: 0, color: tokens.surfaceMutedForeground },
  more: {
    height: 32,
    marginBlockStart: 2,
    marginInlineStart: -8,
    paddingInline: 8,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
  },
  // ---- the figures ----
  facts: {
    display: 'grid',
    margin: 0,
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: { default: 268, [breakpoints.phone]: '100%' },
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    columnGap: 22,
    alignContent: 'start',
  },
  fact: {
    display: 'flex',
    minHeight: 28,
    alignItems: 'center',
    gap: 8,
    fontSize: 13,
  },
  factName: { color: tokens.mutedForeground, whiteSpace: 'nowrap' },
  factSays: {
    margin: 0,
    marginInlineStart: 'auto',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
})

const PIECES = 48
const BAR = 14
/** as many values as are listed before somebody asks for the others */
const FIRST = 5
/** as many different answers as are all told, whether or not two claims give the same */
const ALL_TOLD = 6

interface Said {
  readonly name: string
  readonly says: string
}

function Tick({
  at,
  children,
}: {
  /** how far along the strip, from 0 to 1 */
  at: number
  children: ReactNode
}) {
  const edge = at < 0.04 ? 'start' : at > 0.96 ? 'end' : 'mid'
  return (
    <span
      {...stylex.props(
        styles.tick(
          `${(at * 100).toFixed(2)}%`,
          edge === 'start' ? '0%' : edge === 'end' ? '-100%' : '-50%',
        ),
        edge === 'mid' && styles.tickMid,
        edge === 'end' && styles.tickEnd,
      )}
    >
      {children}
    </span>
  )
}

/** how a field with a scale lies on it: each of its values where they are few, its ends otherwise */
function OnScale({ column, facts, words }: { column: Column; facts: Facts; words: ColumnWords }) {
  const { scale } = facts
  if (scale === null) return null
  const { least, most, few } = scale
  const along = (at: number) => (most === least ? 0 : (at - least) / (most - least))
  const steps = column.kind === 'number' && few !== null && few.length > 1 ? few : null
  return (
    <div>
      <Bits
        bits={stripOf(column, facts, PIECES, null)}
        size="large"
        titleOf={(of) => words.piece(column, facts, of)}
      />
      <div {...stylex.props(styles.ticks, steps === null && styles.ticksLow)}>
        {steps === null
          ? (most === least ? [least] : [least, most]).map((at) => (
              <Tick key={at} at={along(at)}>
                {words.amount(column, at)}
              </Tick>
            ))
          : steps.map(({ at, many }) => (
              <Tick key={at} at={along(at)}>
                <span {...stylex.props(styles.tickName)}>{words.amount(column, at)}</span>
                <span {...stylex.props(styles.tickQuiet)}>{words.count(many)}</span>
              </Tick>
            ))}
      </div>
    </div>
  )
}

/** what was said and how often, the most frequent first */
function ByValue({
  column,
  facts,
  words,
  onPick,
}: {
  column: Column
  facts: Facts
  words: ColumnWords
  /** leads to the claims that say it; none where the list would not count the same ones */
  onPick: ((value: string) => void) | undefined
}) {
  const [open, setOpen] = useState(false)
  // of words everybody writes for themselves only what somebody else says too is worth a line
  const own = column.kind === 'text' && facts.kinds > ALL_TOLD
  const values = own ? facts.values.filter(({ many }) => many > 1) : facts.values
  const kinds = own ? facts.repeated : facts.kinds
  if (values.length === 0)
    return facts.filled === 0 ? null : (
      <p {...stylex.props(styles.note)}>{m.records_allDiffer({ count: facts.filled })}</p>
    )
  const few = values.length <= FIRST + 1 ? values.length : FIRST
  const most = values[0]!.many
  return (
    <>
      {values.slice(0, open ? values.length : few).map(({ key, many }) => {
        const drawn = Math.max(1, Math.round((many / most) * BAR))
        const line = (
          <>
            <span {...stylex.props(styles.valueName)}>{words.value(column, key)}</span>
            <span aria-hidden {...stylex.props(styles.bar)}>
              {Array.from({ length: BAR }, (_, at) => (
                <span key={at} {...stylex.props(styles.piece, at < drawn && styles.pieceOn)} />
              ))}
            </span>
            <span {...stylex.props(styles.many)}>{words.count(many)}</span>
            <span {...stylex.props(styles.share)}>{words.share(many, facts.filled)}</span>
          </>
        )
        return onPick === undefined ? (
          <div key={key} data-value={key} {...stylex.props(styles.value)}>
            {line}
          </div>
        ) : (
          <button
            key={key}
            type="button"
            data-value={key}
            onClick={() => onPick(key)}
            {...stylex.props(styles.value, styles.leads)}
          >
            {line}
          </button>
        )
      })}
      {values.length > few && (
        <Button
          variant="ghost"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={stylex.props(styles.more).className}
        >
          {open ? m.records_less() : m.records_rest({ count: kinds - few })}
        </Button>
      )}
      {open && kinds > values.length && (
        <p {...stylex.props(styles.note)}>{m.table_moreValues({ count: kinds - values.length })}</p>
      )}
    </>
  )
}

/** a field in figures, whatever kind of thing it holds */
const useFieldFacts = (words: ColumnWords) => {
  return (column: Column, facts: Facts, moved: number | null): readonly Said[] => {
    const adjusted: readonly Said[] =
      moved === null ? [] : [{ name: m.records_adjusted(), says: m.records_many({ count: moved }) }]
    if (facts.scale !== null) {
      if (column.kind === 'date')
        return [
          { name: m.records_earliest(), says: words.amount(column, facts.scale.least) },
          { name: m.records_latest(), says: words.amount(column, facts.scale.most) },
          { name: m.records_middleDate(), says: words.amount(column, facts.scale.middle) },
        ]
      return [...scaleFacts(column, { ...facts, blank: 0 }, words), ...adjusted]
    }
    switch (column.kind) {
      case 'text':
        return facts.lengths === null
          ? []
          : [
              { name: m.records_different(), says: words.count(facts.kinds) },
              {
                name: m.records_meanLength(),
                says: m.records_letters({ count: Math.round(facts.lengths.mean) }),
              },
              { name: m.records_repeated(), says: m.records_kinds({ count: facts.repeated }) },
              {
                name: m.records_mostLength(),
                says: m.records_letters({ count: facts.lengths.most }),
              },
            ]
      case 'choice': {
        const unused = (column.options ?? []).filter(
          ({ value }) => !facts.values.some(({ key }) => key === value),
        ).length
        return [
          { name: m.records_used(), says: m.records_kinds({ count: facts.kinds }) },
          { name: m.records_unused(), says: m.records_kinds({ count: unused }) },
          ...adjusted,
        ]
      }
      case 'files': {
        const all = facts.values.reduce((sum, { key, many }) => sum + Number(key) * many, 0)
        return [
          { name: m.records_allFiles(), says: words.count(all) },
          {
            name: m.records_meanFiles(),
            says: m.table_files({
              count: Math.round((all / Math.max(1, facts.filled)) * 10) / 10,
            }),
          },
          ...(facts.blank > 0
            ? [{ name: m.records_noFile(), says: m.records_many({ count: facts.blank }) }]
            : []),
        ]
      }
      default:
        return adjusted
    }
  }
}

const kindOfField = (column: Column): string =>
  column.kind === 'choice'
    ? m.records_choiceOf({ count: column.options?.length ?? 0 })
    : column.kind === 'number'
      ? (column.whole === true ? m.records_whole : m.records_decimal)()
      : kindWord(column.kind)

export function FieldsPanel({
  work,
  go,
  words,
  columns,
}: {
  work: RoundClaims
  go: ClaimsGo
  words: ColumnWords
  columns: readonly Column[]
}) {
  const { place, page } = work
  const figures = useFieldFacts(words)
  const all = page?.facts ?? []
  const filed = place.basis === 'filed'
  return (
    <div data-testid="fields-panel" aria-busy={work.fields.isPlaceholderData}>
      {columns
        // what only a reviewer says was never filed
        .filter((column) => column.field === true && !(filed && column.staff === true))
        .map((column) => {
          const facts = factsOf(all, column.key)
          const changes = column.judged !== undefined && !filed
          const moved = changes ? factsOf(all, movedColumn(column.key)).filled : null
          return (
            <section
              key={column.key}
              aria-label={column.name}
              data-field={column.key}
              {...stylex.props(styles.section)}
            >
              <div {...stylex.props(styles.named)}>
                <h3 {...stylex.props(styles.name)}>{column.name}</h3>
                <div {...stylex.props(styles.under)}>{kindOfField(column)}</div>
                <div {...stylex.props(styles.under)}>
                  {column.staff === true
                    ? m.records_byReviewer({ count: facts.filled })
                    : m.records_filledIn({
                        count: facts.filled,
                        all: facts.filled + facts.blank,
                      })}
                </div>
              </div>
              <div {...stylex.props(styles.middle)}>
                {isScaled(column.kind) ? (
                  <OnScale column={column} facts={facts} words={words} />
                ) : (
                  <ByValue
                    column={column}
                    facts={facts}
                    words={words}
                    onPick={
                      // the list finds a claim by what it was determined as
                      filed && column.judged !== undefined
                        ? undefined
                        : (value) =>
                            go.update({
                              tab: '',
                              ...placeChange({
                                filter: { ...place.table.filter, [column.key]: [value] },
                              }),
                            })
                    }
                  />
                )}
              </div>
              <dl {...stylex.props(styles.facts)}>
                {figures(column, facts, moved).map(({ name, says }) => (
                  <div key={name} {...stylex.props(styles.fact)}>
                    <dt {...stylex.props(styles.factName)}>{name}</dt>
                    <dd {...stylex.props(styles.factSays)}>{says}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )
        })}
    </div>
  )
}

/** whether a field is counted as it was determined, or as it was filed */
export function BasisKeys({
  work,
  go,
  touch = false,
}: {
  work: RoundClaims
  go: ClaimsGo
  touch?: boolean
}) {
  const { place, page } = work
  // the choice stands wherever something can be determined otherwise
  if (page?.fields.some((field) => field.judged && !field.staff) !== true) return null
  return (
    <ToggleGroup
      size={touch ? 'touch' : 'sm'}
      fill={touch}
      aria-label={m.records_basis()}
      value={place.basis}
      onValueChange={(next) => go.update({ basis: next === 'filed' ? 'filed' : '' })}
    >
      <ToggleGroupItem value="determined">{m.claims_determined()}</ToggleGroupItem>
      <ToggleGroupItem value="filed">{m.claims_filed()}</ToggleGroupItem>
    </ToggleGroup>
  )
}
