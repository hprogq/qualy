import * as stylex from '@stylexjs/stylex'
import { generated } from '@qualy/ui/generated'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList, useLocale } from '@qualy/web-i18n'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { AtomicValueField } from '@qualy/web-value-form/InputValueForm'
import { proposedBy } from './hint-words.ts'
import { Sparkle } from './HintMarks.tsx'
import type { Hints } from './hints.ts'
import type { BenchRow } from './rows.ts'
import type { Passing } from './use-passing.ts'
import * as m from '#messages'

// What the reviewer determines out of one answer, and the value the material
// would have it say, which is taken with one press or left where it is.

const styles = stylex.create({
  cell: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 10,
    // in the hand it stands under what is said of it
    order: { default: 0, [breakpoints.phone]: 2 },
    gridColumnStart: { default: 'auto', [breakpoints.phone]: 3 },
    paddingBlock: { default: 0, [breakpoints.phone]: '4px 6px' },
  },
  name: {
    paddingBlockEnd: 4,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  first: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'baseline',
    columnGap: 8,
    margin: 0,
    marginBlockStart: 6,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  firstSays: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  back: {
    flexShrink: 0,
    padding: 0,
    fontSize: 'inherit',
    lineHeight: 'inherit',
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
  problem: {
    margin: 0,
    marginBlockStart: 6,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.danger,
  },
  // ---- a value to take or leave ----
  take: {
    position: 'relative',
    display: 'inline-flex',
    maxWidth: '100%',
    minHeight: { default: 21, [breakpoints.phone]: 26 },
    alignItems: 'center',
    gap: 5,
    padding: 0,
    borderRadius: 5,
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: '21px',
    fontWeight: 600,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
    '::after': {
      content: '""',
      position: 'absolute',
      insetInline: -6,
      insetBlock: { default: -3, [breakpoints.phone]: -9 },
      borderRadius: 7,
      backgroundColor: {
        default: 'transparent',
        ':hover': `color-mix(in oklab, ${tokens.generatedVia} 8%, transparent)`,
      },
    },
  },
  takeSays: { minWidth: 0, overflowWrap: 'anywhere' },
})

export function Determine({ row, passing }: { row: BenchRow; passing: Passing }) {
  const locale = useLocale()
  const words = usePickerWords()
  const { determination } = passing
  return (
    <div role="cell" {...stylex.props(styles.cell)}>
      {row.determined.map(({ id, name, schema }) => {
        const problem = determination.problemOf(id)
        const changed = determination.changed.includes(id)
        return (
          <div key={id} data-determination={id} data-changed={changed || undefined}>
            {/* two made of one answer have to be told apart before either is reached */}
            {row.determined.length > 1 && (
              <div aria-hidden {...stylex.props(styles.name)}>
                {name}
              </div>
            )}
            <AtomicValueField
              hideLabel
              label={m.bench_determinedAs({ name })}
              // what it is called is said beside it as it is reached, and takes no line of its own
              tip={name}
              schema={schema}
              name={id}
              draft={determination.drafts[id]}
              onDraft={(draft) => determination.set(id, draft)}
              locale={locale}
              disabled={determination.locked}
              // one that is still empty as much as one that cannot be taken
              invalid={problem !== undefined}
              words={words}
            />
            {typeof problem === 'string' && (
              <p role="alert" {...stylex.props(styles.problem)}>
                {problem}
              </p>
            )}
            {changed && (
              <p {...stylex.props(styles.first)}>
                {/* what was filed stands beside it already; what an earlier step made of it does not */}
                <span title={determination.saysFirst(id)} {...stylex.props(styles.firstSays)}>
                  {determination.saysFirst(id) === row.says
                    ? m.bench_differsFromFiled()
                    : m.bench_openedAs({ value: determination.saysFirst(id) })}
                </span>
                <button
                  type="button"
                  onClick={() => determination.reset(id)}
                  {...stylex.props(styles.back)}
                >
                  {m.review_resetToFiled()}
                </button>
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** the values the material would have a row say, for as long as it says others */
export const useProposed = (
  row: BenchRow,
  { determination }: Passing,
  hints: Hints | null,
): readonly {
  readonly id: string
  readonly name: string
  readonly says: string
  readonly from: string
  readonly take: () => void
}[] => {
  const listed = useList()
  if (hints === null || determination.locked) return []
  return row.determined.flatMap(({ id, name }) => {
    const value = hints.proposed(id)
    if (value === undefined) return []
    const says = determination.say(id, value.value)
    if (says === determination.saysNow(id)) return []
    return [
      {
        id,
        name,
        says,
        from: proposedBy(value, listed),
        take: () => determination.take(id, value.value),
      },
    ]
  })
}

/** takes one of them: pressed, it is what the field says */
export function Take({
  name,
  says,
  from,
  take,
}: Omit<ReturnType<typeof useProposed>[number], 'id'>) {
  return (
    <button
      type="button"
      data-testid="proposal"
      aria-label={m.bench_hintProposeFor({ name, value: says })}
      title={from}
      onClick={take}
      {...stylex.props(styles.take)}
    >
      <Sparkle />
      <span {...stylex.props(generated.ink, styles.takeSays)}>
        {m.bench_hintPropose({ value: says })}
      </span>
    </button>
  )
}
