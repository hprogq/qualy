import { createContext, type ReactNode, use, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { InfoIcon, TriangleAlertIcon } from 'lucide-react'
import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { layout } from '../../theme/layout.stylex.ts'
import { useArrival } from '../../hooks/use-arrival.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Bone, Words } from '../outline/bone.tsx'
import { useWithin } from '../outline/use-within.ts'
import { waveAt } from '../outline/wave.ts'

// What a sheet about one thing is made of: parts under names of their own,
// facts, and lines. The column at its side is made of the same.

const styles = stylex.create({
  part: {
    fontSize: 14,
    lineHeight: '22px',
    paddingBlockStart: 22,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  // under a name, whose line is as tall as a key at the end of it, so that a
  // part with something to do stands as far from the next as one without
  named: { paddingBlockStart: 20 },
  ruled: {
    marginBlockStart: 24,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  last: { paddingBlockEnd: 28 },
  // what it stands in keeps the margins already
  held: { paddingInline: 0 },
  noted: {
    paddingBlockStart: 18,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  told: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
    paddingBlock: 11,
    paddingInline: 13,
    borderRadius: tokens.radiusLg,
    fontSize: 14,
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceInset,
  },
  // however much is said beside it, what may be done about it is read whole
  toldAct: { display: 'flex', flexShrink: 0 },
  toldDue: {
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 10%, ${tokens.surface})`,
  },
  toldGlyph: { width: 16, height: 16, flexShrink: 0, marginBlockStart: 2.5 },
  toldSays: { minWidth: 0, flexGrow: 1 },
  head: {
    display: 'flex',
    minHeight: 32,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 6,
    marginBlockEnd: 10,
  },
  name: { margin: 0, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  note: { fontSize: 13, color: tokens.mutedForeground },
  spring: { flexGrow: 1 },
  beside: { fontSize: 14, lineHeight: '22px' },
  // several plugins may each have one there, and which comes first is nobody's to know
  besideNext: { marginBlockStart: { default: 26, ':first-child': 0 } },
  besideHead: { display: 'flex', alignItems: 'baseline', gap: 10, marginBlockEnd: 10 },
  besideName: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  besideTools: { fontSize: 13 },
  asideLine: {
    paddingBlock: 8,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  asideUnder: { fontSize: 13, lineHeight: '19px' },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: 18,
    rowGap: 9,
    margin: 0,
    fontSize: 14,
    lineHeight: '22px',
  },
  fact: { display: 'contents' },
  what: { color: tokens.mutedForeground, whiteSpace: 'nowrap' },
  value: { minWidth: 0, margin: 0, overflowWrap: 'anywhere' },
  lines: { margin: 0, padding: 0, listStyle: 'none' },
  seat: {
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 44,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 9,
    paddingInline: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 14,
    lineHeight: '22px',
    textAlign: 'start',
    color: 'inherit',
  },
  // a press on it is a press on a stretch somewhat wider than its words
  opens: {
    width: 'calc(100% + 20px)',
    marginInline: -10,
    paddingInline: 10,
    borderRadius: 7,
    cursor: 'pointer',
    outline: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  // ---- a line of a list as a phone has it ----
  hand: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 60,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 11,
    paddingInline: layout.pageGutter,
    borderInlineWidth: 0,
    borderBlockStartWidth: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundColor: { default: 'transparent', ':active': tokens.hoverSurface },
    fontFamily: 'inherit',
    textAlign: 'start',
    textDecoration: 'none',
    color: 'inherit',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  handStill: { cursor: 'default', backgroundColor: 'transparent' },
  fades: {
    overflow: 'hidden',
    maskImage: 'linear-gradient(to bottom, #000 38%, transparent 96%)',
  },
  handWords: { display: 'block', minWidth: 0, flexGrow: 1 },
  handTop: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'baseline',
    gap: 8,
    fontSize: 15,
    lineHeight: '22px',
  },
  handName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 600,
  },
  handBeside: {
    minWidth: 0,
    flexShrink: 0,
    maxWidth: '50%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  handUnder: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  handEnd: {
    display: 'block',
    flexShrink: 0,
    textAlign: 'end',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
})

interface Told {
  /** something is wrong until somebody does something about it */
  due?: boolean
  /** what may be done about it */
  act?: ReactNode
  children: ReactNode
  'data-testid'?: string
}

/** something to know before what it stands over: in a window, or in a part of a sheet */
export function ToldNote({ due = false, act, children, ...marks }: Told) {
  const Glyph = due ? TriangleAlertIcon : InfoIcon
  return (
    <div {...marks} role="status" {...stylex.props(styles.told, due && styles.toldDue)}>
      <Glyph aria-hidden {...stylex.props(styles.toldGlyph)} />
      <span {...stylex.props(styles.toldSays)}>{children}</span>
      {act !== undefined && <span {...stylex.props(styles.toldAct)}>{act}</span>}
    </div>
  )
}

/**
 * What has to be known of everything on the sheet before the first part of
 * it: that something in it waits to be mended, or that it cannot be changed.
 */
export function FolioNote(told: Told) {
  return (
    <div {...stylex.props(styles.noted)}>
      <ToldNote {...told} />
    </div>
  )
}

/** whether the parts stand in something with margins of its own, as a drawer has */
export const PartsHeld = createContext(false)

/** a part of what scrolls on a sheet, under a name of its own */
export function FolioPart({
  name,
  note,
  tools,
  ruled = false,
  last = false,
  children,
  ...marks
}: {
  name?: ReactNode
  /** a few words after the name */
  note?: ReactNode
  /** what may be done with it, at the far end */
  tools?: ReactNode
  /** a line between it and the part before */
  ruled?: boolean
  last?: boolean
  children: ReactNode
  'data-testid'?: string
}) {
  const held = use(PartsHeld)
  const arrival = useArrival()
  return (
    <section
      {...marks}
      {...stylex.props(
        styles.part,
        arrival,
        name !== undefined && styles.named,
        held && styles.held,
        ruled && styles.ruled,
        last && styles.last,
      )}
    >
      {name !== undefined && (
        <div {...stylex.props(styles.head)}>
          <h3 {...stylex.props(styles.name)}>{name}</h3>
          {note !== undefined && <span {...stylex.props(styles.note)}>{note}</span>}
          <span {...stylex.props(styles.spring)} />
          {tools}
        </div>
      )}
      {children}
    </section>
  )
}

/** a part of the column at the side */
export function AsidePart({
  name,
  tools,
  first = false,
  children,
}: {
  name?: ReactNode
  tools?: ReactNode
  first?: boolean
  children: ReactNode
}) {
  const arrival = useArrival()
  return (
    <section {...stylex.props(styles.beside, arrival, !first && styles.besideNext)}>
      {name !== undefined && (
        <div {...stylex.props(styles.besideHead)}>
          <h3 {...stylex.props(styles.besideName)}>{name}</h3>
          <span {...stylex.props(styles.spring)} />
          {tools !== undefined && <span {...stylex.props(styles.besideTools)}>{tools}</span>}
        </div>
      )}
      {children}
    </section>
  )
}

/** a few lines of the column at the side before they are here, each with a word under it */
export function AsideWaits({ rows = 2 }: { rows?: number }) {
  return (
    <div aria-hidden>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} {...stylex.props(styles.asideLine, waveAt(row))}>
          <Words w={[148, 112, 168][row % 3]!} />
          <Words w={[96, 128, 84][row % 3]!} h={9} xstyle={styles.asideUnder} />
        </div>
      ))}
    </div>
  )
}

/** what there is to know of it, a name and a value to each line; what does not apply is false */
export function FactList({
  of,
  ...marks
}: {
  of: readonly (readonly [name: string, value: ReactNode] | false)[]
  'data-testid'?: string
}) {
  return (
    <dl {...marks} {...stylex.props(styles.facts)}>
      {of
        .filter((one) => one !== false)
        .map(([name, value]) => (
          <div key={name} {...stylex.props(styles.fact)}>
            <dt {...stylex.props(styles.what)}>{name}</dt>
            <dd {...stylex.props(styles.value)}>{value}</dd>
          </div>
        ))}
    </dl>
  )
}

/** the same with the values still on their way: their names stand where they are going to */
export function FactWaits({ names }: { names: readonly string[] }) {
  return (
    <FactList
      of={names.map((name, at) => [
        name,
        <Words key={name} w={[112, 76, 148, 60, 96][at % 5]!} xstyle={waveAt(at)} />,
      ])}
    />
  )
}

export function FolioLines({
  children,
  ...marks
}: {
  children: ReactNode
  'data-testid'?: string
  'aria-label'?: string
}) {
  return (
    <ul {...marks} {...stylex.props(styles.lines)}>
      {children}
    </ul>
  )
}

/** one of them, which opens something where a press on it means anything */
export function LineOf({
  children,
  onOpen,
  ...marks
}: {
  children: ReactNode
  onOpen?: (() => void) | undefined
  [mark: `data-${string}`]: string | undefined
}) {
  return (
    <li {...marks} {...stylex.props(styles.seat)}>
      {onOpen === undefined ? (
        <div {...stylex.props(styles.line)}>{children}</div>
      ) : (
        <button type="button" onClick={onOpen} {...stylex.props(styles.line, styles.opens)}>
          {children}
        </button>
      )}
    </li>
  )
}

/** one row of a table as a phone has it: its name, a few words under it, and the figure that matters */
export function HandLine({
  name,
  beside,
  under,
  end,
  lead,
  onOpen,
  link,
  ...marks
}: {
  name: ReactNode
  beside?: ReactNode
  under?: ReactNode
  end?: ReactNode
  /** before its name: a mark, or a box to take it with others */
  lead?: ReactNode
  /** what a press on it opens; one with nothing to open is only read */
  onOpen?: (() => void) | undefined
  /** or it leads to a page of its own: the link, handed what is written on it */
  link?:
    | ((key: { readonly className: string; readonly children: ReactNode }) => ReactNode)
    | undefined
  [mark: `data-${string}`]: string | undefined
}) {
  const arrival = useArrival()
  const said = (
    <>
      {lead}
      <span {...stylex.props(styles.handWords)}>
        <span {...stylex.props(styles.handTop)}>
          <span {...stylex.props(styles.handName)}>{name}</span>
          {beside !== undefined && beside !== null && (
            <span {...stylex.props(styles.handBeside)}>{beside}</span>
          )}
        </span>
        {under !== undefined && under !== null && (
          <span {...stylex.props(styles.handUnder)}>{under}</span>
        )}
      </span>
      {end !== undefined && <span {...stylex.props(styles.handEnd)}>{end}</span>}
    </>
  )
  if (link !== undefined) {
    return (
      <div {...marks}>
        {link({ className: stylex.props(styles.hand, arrival).className ?? '', children: said })}
      </div>
    )
  }
  return onOpen === undefined ? (
    <div {...marks} {...stylex.props(styles.hand, styles.handStill, arrival)}>
      {said}
    </div>
  ) : (
    <button type="button" {...marks} onClick={onOpen} {...stylex.props(styles.hand, arrival)}>
      {said}
    </button>
  )
}

/** such rows before they are here */
export function HandWaits({
  rows = 7,
  lead,
  end = true,
}: {
  rows?: number
  /** what stands before the name of each */
  lead?: 'box' | 'ring'
  end?: boolean
}) {
  const own = useRef<HTMLDivElement>(null)
  useWithin(own)
  return (
    <div ref={own} aria-hidden data-slot="hand-waits" {...stylex.props(styles.fades)}>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} {...stylex.props(styles.hand, styles.handStill, waveAt(row))}>
          {lead !== undefined && (
            <Bone
              w={lead === 'box' ? 16 : 20}
              h={lead === 'box' ? 16 : 20}
              round={lead === 'ring'}
            />
          )}
          <span {...stylex.props(styles.handWords)}>
            <span {...stylex.props(styles.handTop)}>
              <Words w={[132, 96, 164, 118, 148, 88][row % 6]!} h={11} />
            </span>
            <span {...stylex.props(styles.handUnder)}>
              <Words w={[92, 140, 76, 112, 84, 128][row % 6]!} h={9} />
            </span>
          </span>
          {end && (
            <span {...stylex.props(styles.handEnd)}>
              <Words w={[46, 58, 40][row % 3]!} h={9} end />
            </span>
          )}
        </div>
      ))}
    </div>
  )
}
