import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// What a question is set up with in the hand: everything on a line of its
// own with what it is set to at the end of it, and what is chosen comes up
// from below. One left edge and one right edge, all the way down.

const styles = stylex.create({
  part: { paddingBlockStart: 24, paddingInline: layout.pageGutter },
  heading: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 9,
    margin: 0,
    paddingBlockEnd: 4,
    fontSize: 15,
    lineHeight: '24px',
    fontWeight: 600,
    color: tokens.mutedForeground,
  },
  owes: { fontSize: 14, fontWeight: 400, color: tokens.warningForeground },
  aside: { marginInlineStart: 'auto', fontSize: 14, fontWeight: 400 },
  choice: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 55,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 9,
    paddingInline: 0,
    borderWidth: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontFamily: 'inherit',
    fontSize: 16,
    lineHeight: '24px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'block', fontWeight: 500, overflowWrap: 'anywhere' },
  on: { fontWeight: 600 },
  says: { display: 'block', fontSize: 14, lineHeight: '20px', color: tokens.mutedForeground },
  end: { flexShrink: 0, fontSize: 14, color: tokens.mutedForeground },
  tick: { width: 18, height: 18, flexShrink: 0, strokeWidth: 2.6 },
  noTick: { width: 18, flexShrink: 0 },
  textKey: {
    height: 44,
    flexShrink: 0,
    padding: 0,
    borderWidth: 0,
    fontFamily: 'inherit',
    fontSize: 15,
    fontWeight: 600,
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  // what is under the head and does not go away with the rows
  strip: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 3,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    backgroundColor: tokens.background,
  },
  which: { paddingBlock: '10px 2px', paddingInline: layout.pageGutter },
  say: {
    display: 'flex',
    minHeight: 46,
    alignItems: 'center',
    gap: 12,
    paddingInline: layout.pageGutter,
  },
  sayWords: {
    minWidth: 0,
    flexGrow: 1,
    margin: 0,
    fontSize: 14,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
})

export function HandPart({
  name,
  owes,
  aside,
  children,
}: {
  name: string
  /** what is wanting of it, or wrong with it */
  owes?: string | undefined
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section data-enters="" {...stylex.props(styles.part)}>
      <h2 {...stylex.props(styles.heading)}>
        {name}
        {owes !== undefined && <span {...stylex.props(styles.owes)}>{owes}</span>}
        {aside !== undefined && <span {...stylex.props(styles.aside)}>{aside}</span>}
      </h2>
      {children}
    </section>
  )
}

/** one of a few, each on a line with what it means */
export function HandChoices<Value extends string>({
  label,
  value,
  choices,
  onPick,
}: {
  label: string
  value: Value
  choices: readonly {
    readonly value: Value
    readonly name: ReactNode
    readonly says?: ReactNode
    readonly end?: ReactNode
  }[]
  onPick: (value: Value) => void
}) {
  return (
    <div role="radiogroup" aria-label={label}>
      {choices.map((one) => {
        const on = one.value === value
        return (
          <button
            key={one.value}
            type="button"
            role="radio"
            aria-checked={on}
            data-choice={one.value}
            onClick={() => onPick(one.value)}
            {...stylex.props(styles.choice)}
          >
            <span {...stylex.props(styles.words)}>
              <span {...stylex.props(styles.name, on && styles.on)}>{one.name}</span>
              {one.says !== undefined && <span {...stylex.props(styles.says)}>{one.says}</span>}
            </span>
            {one.end !== undefined && <span {...stylex.props(styles.end)}>{one.end}</span>}
            {on ? (
              <CheckIcon aria-hidden {...stylex.props(styles.tick)} />
            ) : (
              <span aria-hidden {...stylex.props(styles.noTick)} />
            )}
          </button>
        )
      })}
    </div>
  )
}

/** a few words that do something, at the end of a line */
export function TextKey({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} {...stylex.props(styles.textKey)}>
      {children}
    </button>
  )
}

/** what stays under the head: which of the lists it is, and what may be done with that */
export function HandStrip({
  which,
  says,
  children,
}: {
  which?: ReactNode
  says?: ReactNode
  /** keys at the end of what is said */
  children?: ReactNode
}) {
  return (
    <div {...stylex.props(styles.strip)}>
      {which !== undefined && <div {...stylex.props(styles.which)}>{which}</div>}
      <div {...stylex.props(styles.say)}>
        {typeof says === 'string' ? <p {...stylex.props(styles.sayWords)}>{says}</p> : says}
        {children}
      </div>
    </div>
  )
}
