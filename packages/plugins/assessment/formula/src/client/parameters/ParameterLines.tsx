import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef, useState } from 'react'
import { displayTitle, inputOrder, type NormalizedInputSchema } from '@qualy/value-schema'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { rail as at } from '@qualy/ui/rail/widths.stylex'
import { marks as toneMarks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { CornerDownLeftIcon, PencilIcon, PlusIcon } from 'lucide-react'
import { IconKey } from '../workbench/IconKey.tsx'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import { ParameterCard, type ParameterEdit } from './ParameterCard.tsx'
import { useReorder } from '@qualy/ui/use-reorder'
import * as m from '#messages'

// The parameters under their entry in the rail: what people call each and what
// the source does. One is changed in a window beside it, taken along by the
// hand to another place, or put into the code where the caret stands; and while
// one is pointed at, everything about it on the page is lit.

const styles = stylex.create({
  list: {
    display: { default: 'block', [at.slim]: 'none' },
    minHeight: 0,
    flexGrow: 0,
    flexShrink: 1,
    overflowX: 'hidden',
    overflowY: 'auto',
    scrollbarWidth: 'none',
    margin: '3px 10px 0 24px',
    padding: 0,
    paddingInlineStart: 4,
    borderInlineStartWidth: 1.5,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)`,
    listStyle: 'none',
  },
  // it goes on past its foot, and is seen to
  goesOn: {
    maskImage: 'linear-gradient(to bottom, #000 calc(100% - 44px), transparent)',
  },
  line: {
    position: 'relative',
    display: 'flex',
    height: 32,
    alignItems: 'center',
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    '--name': { default: 'block', ':hover': 'none', ':focus-within': 'none' },
  },
  open: { backgroundColor: tokens.hoverSurface },
  lifted: { opacity: 0.5 },
  before: { boxShadow: `inset 0 2px 0 0 ${tokens.primary}` },
  after: { boxShadow: `inset 0 -2px 0 0 ${tokens.primary}` },
  // as wide as the line, which its window stands beside
  key: {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 7,
    paddingBlock: 0,
    paddingInline: '8px 9px',
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: 'transparent',
    font: 'inherit',
    fontSize: 14,
    lineHeight: '20px',
    color: 'inherit',
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  still: { cursor: 'default' },
  title: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  name: {
    flexShrink: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    marginInlineStart: 'auto',
    fontSize: 11.5,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  yields: { display: 'var(--name)' },
  unused: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 12,
    fontWeight: 500,
    color: tokens.warningForeground,
  },
  piece: { width: 8, height: 8, flexShrink: 0, borderRadius: 2 },
  added: { backgroundColor: toneMarks.settled },
  changed: { backgroundColor: tokens.foreground },
  acts: {
    position: 'relative',
    zIndex: 1,
    display: {
      default: 'none',
      [stylex.when.ancestor(':hover')]: 'flex',
      [stylex.when.ancestor(':focus-within')]: 'flex',
    },
    marginInlineStart: 'auto',
    paddingInlineEnd: 2,
  },
  act: { width: 26, height: 26 },
  card: { padding: 0, gap: 0 },
  add: { width: 26, height: 26, pointerEvents: 'auto' },
})

/** what a proposal does with one of them */
export type ParameterMark = 'added' | 'changed'

export interface ParameterEditing {
  readonly onDone: (edit: ParameterEdit) => void
  readonly onRemove: (name: string) => void
  readonly onMove: (from: number, to: number) => void
  /** puts it into the code; left out where there is none to put it in */
  readonly onInsert?: ((name: string) => void) | undefined
}

/** whether there is more of it below than is seen */
const useGoesOn = (count: number) => {
  const list = useRef<HTMLUListElement>(null)
  const [goesOn, setGoesOn] = useState(false)
  useEffect(() => {
    const node = list.current
    if (node === null) return
    const look = () => setGoesOn(node.scrollHeight - node.scrollTop - node.clientHeight > 6)
    look()
    const watch = new ResizeObserver(look)
    watch.observe(node)
    node.addEventListener('scroll', look, { passive: true })
    return () => {
      watch.disconnect()
      node.removeEventListener('scroll', look)
    }
  }, [count])
  return { list, goesOn }
}

export function ParameterLines({
  parameters,
  unused,
  marked,
  lit,
  onLit,
  editing,
}: {
  readonly parameters: NormalizedInputSchema
  /** the ones the code does nothing with */
  readonly unused?: ReadonlySet<string> | undefined
  readonly marked?: ReadonlyMap<string, ParameterMark> | undefined
  readonly lit: string | null
  readonly onLit: (name: string | null) => void
  /** left out where they are only read */
  readonly editing?: ParameterEditing | undefined
}) {
  const locale = useLocale()
  const names = inputOrder(parameters)
  const [open, setOpen] = useState<string | null>(null)
  const order = useReorder(names.length, (from, to) => editing?.onMove(from, to))
  const { list, goesOn } = useGoesOn(names.length)
  if (names.length === 0) return null
  return (
    <ul
      ref={list}
      aria-label={m.parameters_label()}
      data-testid="formula-parameter-lines"
      onPointerLeave={() => onLit(null)}
      {...stylex.props(styles.list, goesOn && styles.goesOn)}
    >
      {names.map((name, index) => {
        const title = displayTitle(parameters.properties[name]!, name, locale)
        const mark = marked?.get(name)
        const key = (
          <button
            type="button"
            data-testid="formula-parameter-line"
            // only read, it is only pointed at
            {...(editing === undefined
              ? { disabled: true }
              : {
                  onPointerDown: order.handle(index).onPointerDown,
                  onPointerUp: order.handle(index).onPointerUp,
                })}
            {...stylex.props(styles.key, editing === undefined && styles.still)}
          >
            <span {...stylex.props(styles.title)}>{title}</span>
            {mark === undefined ? null : (
              <span
                aria-label={
                  mark === 'added' ? m.review_parameterAdded() : m.review_parameterChanged()
                }
                data-mark={mark}
                {...stylex.props(styles.piece, styles[mark])}
              />
            )}
            {unused?.has(name) === true ? (
              <span {...stylex.props(styles.unused, editing !== undefined && styles.yields)}>
                {m.parameter_unused()}
              </span>
            ) : (
              <span {...stylex.props(w.code, styles.name, editing !== undefined && styles.yields)}>
                {name}
              </span>
            )}
          </button>
        )
        return (
          <li
            key={name}
            data-name={name}
            data-lit={lit === name || undefined}
            onPointerEnter={() => onLit(name)}
            onFocus={() => onLit(name)}
            onBlur={() => onLit(null)}
            {...(editing === undefined ? {} : order.row(index))}
            {...stylex.props(
              styles.line,
              (open === name || lit === name) && styles.open,
              order.lifted(index) && styles.lifted,
              order.edge(index) === 'before' && styles.before,
              order.edge(index) === 'after' && styles.after,
              stylex.defaultMarker(),
            )}
          >
            {editing === undefined ? (
              key
            ) : (
              <>
                <Popover open={open === name} onOpenChange={(next) => setOpen(next ? name : null)}>
                  <PopoverTrigger asChild>{key}</PopoverTrigger>
                  <PopoverContent
                    side="right"
                    align="start"
                    sideOffset={14}
                    width={436}
                    fitViewport
                    aria-label={m.parameter_edit()}
                    xstyle={styles.card}
                  >
                    <ParameterCard
                      parameters={parameters}
                      name={name}
                      onClose={() => setOpen(null)}
                      onDone={(edit) => {
                        setOpen(null)
                        editing.onDone(edit)
                      }}
                      onRemove={() => {
                        setOpen(null)
                        editing.onRemove(name)
                      }}
                    />
                  </PopoverContent>
                </Popover>
                <span {...stylex.props(styles.acts)}>
                  {editing.onInsert !== undefined && (
                    <IconKey
                      label={m.parameter_insert()}
                      data-testid="formula-parameter-insert"
                      onClick={() => editing.onInsert?.(name)}
                      xstyle={styles.act}
                    >
                      <CornerDownLeftIcon size={15} aria-hidden />
                    </IconKey>
                  )}
                  <IconKey
                    label={m.parameter_edit()}
                    onClick={() => setOpen(name)}
                    xstyle={styles.act}
                  >
                    <PencilIcon size={14} aria-hidden />
                  </IconKey>
                </span>
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** the key beside the number of parameters, and the window a new one is written in */
export function AddParameter({
  parameters,
  onDone,
}: {
  readonly parameters: NormalizedInputSchema
  readonly onDone: (edit: ParameterEdit) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconKey label={m.parameter_add()} data-testid="formula-parameter-add" xstyle={styles.add}>
          <PlusIcon size={16} aria-hidden />
        </IconKey>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={20}
        width={436}
        fitViewport
        aria-label={m.parameter_add()}
        xstyle={styles.card}
      >
        <ParameterCard
          parameters={parameters}
          name={null}
          onClose={() => setOpen(false)}
          onDone={(edit) => {
            setOpen(false)
            onDone(edit)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
