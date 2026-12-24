import * as stylex from '@stylexjs/stylex'
import { Count } from '@qualy/ui/count'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { ALL, type Mark, markLabel, MARKS } from './marks.ts'
import type { QueuePage } from './queue.ts'

// What the queue is narrowed by.

const TOOLBAR_WIDE = '@container review-board (min-width: 1240px)'

const styles = stylex.create({
  // the keys that narrow the queue to one kind of round: a quiet outline
  // at rest, the product's ink where chosen
  marks: {
    display: { default: 'none', [TOOLBAR_WIDE]: 'flex' },
    minWidth: 0,
    overflowX: 'auto',
    scrollbarWidth: 'none',
    alignItems: 'center',
    gap: 6,
  },
  markSelect: {
    display: { default: 'block', [TOOLBAR_WIDE]: 'none' },
    flex: '0 1 10rem',
    minWidth: 0,
  },
  markTrigger: { width: '100%' },
  markOption: {
    display: 'flex',
    width: '100%',
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  markOptionLabel: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
  filterCount: { marginInlineStart: 0, flexShrink: 0 },
  mark: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingInline: 14,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: {
      default: tokens.border,
      ':hover': `color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
    },
    borderRadius: 999,
    backgroundColor: tokens.surface,
    color: tokens.foreground,
    fontFamily: 'inherit',
    fontSize: 13,
    whiteSpace: 'nowrap',
    cursor: 'pointer',
    transitionProperty: 'background-color, border-color, color',
    transitionDuration: '120ms',
  },
  markOn: {
    borderColor: { default: tokens.primary, ':hover': tokens.primary },
    backgroundColor: tokens.primary,
    color: tokens.primaryForeground,
    fontWeight: 500,
  },
  markCount: {
    fontSize: 12,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  markCountOn: { color: 'inherit', opacity: 0.72 },
  filterWidth: { width: '100%' },
})

/**
 * One narrowing of the queue: everything, or one of something.
 *
 * The empty value is the whole list rather than a blank, so the control
 * always says what the reader is looking at instead of what they are not.
 */
export function Filter({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: readonly (readonly [string, string])[]
  onChange: (next: string) => void
}) {
  return (
    <Select
      value={value === '' ? ALL : value}
      onValueChange={(next) => onChange(next === ALL ? '' : next)}
    >
      <SelectTrigger aria-label={label} xstyle={styles.filterWidth}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{label}</SelectItem>
        {options.map(([id, name]) => (
          <SelectItem key={id} value={id}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function StatusFilter({
  value,
  counts,
  onChange,
}: {
  value: Mark | typeof ALL
  counts: QueuePage['marks']
  onChange: (value: string) => void
}) {
  const options = [
    { key: ALL, label: m.review_markAll(), count: counts.all },
    ...MARKS.map((mark) => ({ key: mark, label: markLabel(mark), count: counts[mark] })),
  ]
  return (
    <>
      <div role="group" aria-label={m.review_markGroup()} {...stylex.props(styles.marks)}>
        {options.map(({ key, label, count }) => (
          <button
            key={key}
            type="button"
            data-testid="review-mark"
            data-mark={key}
            aria-pressed={value === key}
            onClick={() => onChange(key)}
            {...stylex.props(styles.mark, value === key && styles.markOn)}
          >
            {label}
            <span {...stylex.props(styles.markCount, value === key && styles.markCountOn)}>
              {count}
            </span>
          </button>
        ))}
      </div>
      <div {...stylex.props(styles.markSelect)}>
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger aria-label={m.review_markGroup()} xstyle={styles.markTrigger}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map(({ key, label, count }) => {
              const name = key === ALL ? m.review_markAllStatuses() : label
              return (
                <SelectItem key={key} value={key}>
                  <span {...stylex.props(styles.markOption)}>
                    <span title={name} {...stylex.props(styles.markOptionLabel)}>
                      {name}
                    </span>
                    <Count xstyle={styles.filterCount}>{count}</Count>
                  </span>
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>
      </div>
    </>
  )
}
