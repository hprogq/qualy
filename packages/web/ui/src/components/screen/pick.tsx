import * as stylex from '@stylexjs/stylex'

import type { StyleXStyles } from '@stylexjs/stylex'
import { tokens } from '../../theme/tokens.stylex.ts'

import { Checkbox } from '../checkbox.tsx'

const styles = stylex.create({
  cellLive: {
    cursor: 'pointer',
    backgroundColor: {
      default: null,
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 70%, transparent)`,
    },
  },
  cellDisabled: {
    color: tokens.mutedForeground,
  },

  cellName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  spacer: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  tally: {
    flexShrink: 0,
    fontSize: '0.75rem',
    lineHeight: '1rem',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  list: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    overflow: 'hidden',
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
  },
  listHead: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 30%, transparent)`,
    paddingInline: 12,
    paddingBlock: 6,
  },
  listTitle: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: '0.75rem',
    lineHeight: '1rem',
    fontWeight: 600,
  },
  toggleAll: {
    flexShrink: 0,
    fontSize: '0.75rem',
    lineHeight: '1rem',
    fontWeight: 500,
    textDecoration: {
      default: 'none',
      ':hover': 'underline',
    },
  },
  row: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 10,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingInline: 12,
    paddingBlock: 8,
    fontSize: '0.875rem',
    lineHeight: 1,
    fontWeight: 400,
    userSelect: 'none',
    transitionProperty: 'color, background-color, border-color',
    transitionDuration: '150ms',
    transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
  },
  // a name with something under it: the box stays beside the name
  rowTall: { alignItems: 'flex-start' },
  named: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 6 },
  // on the name's own line, whose box is taller than the letters in it
  namedLine: { paddingBlock: 3 },
  detail: {
    fontSize: '0.75rem',
    lineHeight: '1rem',
    overflowWrap: 'anywhere',
    color: tokens.mutedForeground,
  },
  note: {
    minWidth: 0,
    flexShrink: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    fontSize: '0.6875rem',
    color: tokens.mutedForeground,
  },
})

/**
 * One named group of tick boxes, in a box of its own, with a select-all.
 *
 * For lists long enough that a reader arrives looking for a section rather
 * than for a row - a permission catalog, mainly. The header carries how many
 * of the group are on, so the shape of a role is legible without reading
 * every box.
 *
 * A row's `note` is a word at its end; its `detail` is a sentence under the
 * name, for what somebody should know before ticking it.
 */
export function PickList({
  title,
  count,
  options,
  selected,
  onChange,
  toggleAllLabel,
  disabled = false,
  xstyle,
}: {
  title: string
  /** how many of this group are on, as the caller wants it worded */
  count?: React.ReactNode
  options: readonly {
    value: string
    label: string
    note?: React.ReactNode
    detail?: React.ReactNode
  }[]
  selected: readonly string[]
  onChange: (next: string[]) => void
  toggleAllLabel: string
  disabled?: boolean
  xstyle?: StyleXStyles
}) {
  const values = options.map((option) => option.value)
  const all = values.every((value) => selected.includes(value))
  return (
    <section {...stylex.props(styles.list, xstyle)}>
      <div {...stylex.props(styles.listHead)}>
        <h3 {...stylex.props(styles.listTitle)}>{title}</h3>
        {count !== undefined && <span {...stylex.props(styles.tally)}>{count}</span>}
        <span {...stylex.props(styles.spacer)} />
        {/* one box is its own select-all */}
        {!disabled && options.length > 1 && (
          <button
            type="button"
            {...stylex.props(styles.toggleAll)}
            aria-pressed={all}
            onClick={() =>
              onChange(
                all
                  ? selected.filter((value) => !values.includes(value))
                  : [...new Set([...selected, ...values])],
              )
            }
          >
            {toggleAllLabel}
          </button>
        )}
      </div>
      {options.map((option) => {
        const on = selected.includes(option.value)
        return (
          <label
            key={option.value}
            data-picked={on}
            {...stylex.props(
              styles.row,
              option.detail !== undefined && styles.rowTall,
              disabled ? styles.cellDisabled : styles.cellLive,
            )}
          >
            <Checkbox
              checked={on}
              disabled={disabled}
              onCheckedChange={() =>
                onChange(
                  on
                    ? selected.filter((value) => value !== option.value)
                    : [...selected, option.value],
                )
              }
            />
            {option.detail === undefined ? (
              <span {...stylex.props(styles.cellName)}>{option.label}</span>
            ) : (
              <span {...stylex.props(styles.named)}>
                <span {...stylex.props(styles.cellName, styles.namedLine)}>{option.label}</span>
                <span {...stylex.props(styles.detail)}>{option.detail}</span>
              </span>
            )}
            <span {...stylex.props(styles.spacer)} />
            {option.note !== undefined && <span {...stylex.props(styles.note)}>{option.note}</span>}
          </label>
        )
      })}
    </section>
  )
}
