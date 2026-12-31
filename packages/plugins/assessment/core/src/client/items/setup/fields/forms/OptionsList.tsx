import { useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { GripVerticalIcon, PauseIcon, PlusIcon, XIcon } from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { IconKey } from '@qualy/ui/icon-key'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useOrder } from '@qualy/ui/use-order'
import { nextOptionKey, type OptionDraft } from '../../../editor/draft/shape.ts'
import { Further, Labelled, SmallKey } from './parts.tsx'
import * as m from '#messages'

// The options of a field that belongs to nothing else, written one under
// another. One that claims may have chosen already is only put out of use:
// those who chose it keep their word, and nobody else is offered it.

const styles = stylex.create({
  list: { position: 'relative', display: 'grid', gap: 6 },
  line: {
    position: 'relative',
    display: 'flex',
    height: { default: 36, [breakpoints.phone]: 46 },
    boxSizing: 'border-box',
    alignItems: 'center',
    paddingInlineStart: 4,
    paddingInlineEnd: 4,
    borderRadius: { default: 9, [breakpoints.phone]: 11 },
    backgroundColor: tokens.surface,
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus-within': `inset 0 0 0 1.5px ${tokens.foreground}`,
    },
  },
  held: {
    zIndex: 2,
    boxShadow: `0 0 0 1px ${tokens.border}, 0 10px 24px -10px rgb(0 0 0 / 0.3)`,
  },
  grip: {
    display: 'grid',
    width: { default: 18, [breakpoints.phone]: 34 },
    height: '100%',
    flexShrink: 0,
    placeItems: 'center',
    color: `color-mix(in oklab, ${tokens.foreground} 26%, transparent)`,
    cursor: 'grab',
    touchAction: 'none',
  },
  gripSign: { width: 13, height: 13 },
  box: {
    minWidth: 0,
    height: '100%',
    flexGrow: 1,
    paddingInline: '6px 8px',
    borderWidth: 0,
    outline: 'none',
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    color: tokens.foreground,
    backgroundColor: 'transparent',
    '::placeholder': { color: tokens.mutedForeground, opacity: 1 },
  },
  adds: { display: 'block', marginBlockStart: 6, marginInlineStart: -6 },
  sign: { width: 14, height: 14 },
  off: {
    display: 'flex',
    minHeight: 34,
    alignItems: 'center',
    gap: 8,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    color: tokens.mutedForeground,
  },
  offName: { minWidth: 0, flexGrow: 1, overflowWrap: 'anywhere' },
  count: { fontVariantNumeric: 'tabular-nums' },
})

/** an option's value is its identity until a rule lends it one */
const valued = (option: OptionDraft): OptionDraft =>
  option.value === '' ? { ...option, value: option.id } : option

export function OptionsList({
  options,
  stored,
  wrong,
  onChange,
}: {
  options: readonly OptionDraft[]
  /** the ones the question carries while it is in use */
  stored: ReadonlySet<string>
  /** what is wrong with them, or missing */
  wrong?: string | undefined
  onChange: (next: OptionDraft[]) => void
}) {
  const live = options.filter(({ enabled }) => enabled)
  const off = options.filter(({ enabled }) => !enabled)
  const put = (next: readonly OptionDraft[]) => onChange([...next, ...off])
  const order = useOrder((key, to) => {
    const moved = live.find(({ id }) => id === key)
    if (moved !== undefined) put(live.filter((one) => one !== moved).toSpliced(to, 0, moved))
  })
  const rows = useRef<HTMLDivElement>(null)
  // the one that was just added is written next
  const [added, setAdded] = useState<string | null>(null)
  useEffect(() => {
    if (added === null) return
    rows.current?.querySelector<HTMLInputElement>(`[data-option="${added}"] input`)?.focus()
    setAdded(null)
  }, [added])
  const add = (at = live.length) => {
    const option = valued({ id: nextOptionKey(), value: '', label: '', enabled: true })
    put(live.toSpliced(at, 0, option))
    setAdded(option.id)
  }
  return (
    <Labelled name={m.items_options()} sub={wrong} wrong={wrong !== undefined}>
      <span ref={rows} data-testid="options" {...stylex.props(styles.list)}>
        {live.map((option, at) => {
          const kept = stored.has(option.id)
          const name = option.label.trim()
          return (
            <span key={option.id} ref={order.seat(option.id)} data-option={option.id}>
              <span {...stylex.props(styles.line, order.held === option.id && styles.held)}>
                <span
                  aria-hidden
                  onPointerDown={(event) => order.take(event, option.id)}
                  {...stylex.props(styles.grip)}
                >
                  <GripVerticalIcon {...stylex.props(styles.gripSign)} />
                </span>
                <input
                  type="text"
                  {...noAutofill}
                  aria-label={m.setup_optionAt({ no: at + 1 })}
                  value={option.label}
                  maxLength={100}
                  placeholder={m.items_optionPlaceholder()}
                  onChange={(event) =>
                    put(
                      live.map((one) =>
                        one.id === option.id ? { ...one, label: event.target.value } : one,
                      ),
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    add(at + 1)
                  }}
                  {...stylex.props(styles.box)}
                />
                {live.length > 1 && (
                  <IconKey
                    label={
                      kept
                        ? m.setup_optionStop({ name })
                        : m.setup_optionDrop({ name: name || m.items_options() })
                    }
                    title={kept ? m.setup_optionStopSays() : undefined}
                    onClick={() =>
                      onChange(
                        kept
                          ? options.map((one) =>
                              one.id === option.id ? { ...one, enabled: false } : one,
                            )
                          : options.filter(({ id }) => id !== option.id),
                      )
                    }
                  >
                    {kept ? (
                      <PauseIcon aria-hidden {...stylex.props(styles.sign)} />
                    ) : (
                      <XIcon aria-hidden {...stylex.props(styles.sign)} />
                    )}
                  </IconKey>
                )}
              </span>
            </span>
          )
        })}
      </span>
      <span {...stylex.props(styles.adds)}>
        <SmallKey onClick={() => add()}>
          <PlusIcon aria-hidden {...stylex.props(styles.sign)} />
          {m.items_choiceAdd()}
        </SmallKey>
      </span>
      {off.length > 0 && (
        <Further
          name={
            <>
              {m.items_disabledOptions()}
              <span {...stylex.props(styles.count)}>{off.length}</span>
            </>
          }
          open={false}
        >
          {off.map((option) => (
            <span key={option.id} data-option-off={option.id} {...stylex.props(styles.off)}>
              <span {...stylex.props(styles.offName)}>{option.label}</span>
              <SmallKey
                onClick={() =>
                  onChange([
                    ...live,
                    { ...option, enabled: true },
                    ...off.filter(({ id }) => id !== option.id),
                  ])
                }
              >
                {m.items_optionRestore()}
              </SmallKey>
            </span>
          ))}
        </Further>
      )}
    </Labelled>
  )
}
