import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  MinusIcon,
} from 'lucide-react'
import { Checkbox } from '@qualy/ui/checkbox'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { ChangeEntry, LineEntry } from '../view.ts'
import { Row, Rows } from './card-kit.tsx'
import { CardPart, type Tell } from './CardPart.tsx'
import { IconAct } from './controls.tsx'
import { shared } from './shared.styles.ts'
import { ThingLink } from './Steps.tsx'

const s = stylex.create({
  lines: { margin: 0, padding: 0, listStyleType: 'none' },
  line: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  head: {
    display: 'flex',
    minHeight: { default: 62, [breakpoints.phone]: 64 },
    alignItems: 'center',
  },
  // what came of them, one name under the other
  brief: { minHeight: { default: 44, [breakpoints.phone]: 48 } },
  mark: {
    display: 'grid',
    width: 42,
    flexShrink: 0,
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingInlineStart: 15,
  },
  tick: { cursor: 'pointer' },
  words: { minWidth: 0, flexGrow: 1, paddingBlock: 8, paddingInlineEnd: 9 },
  // the one that lies open on its page
  here: { backgroundColor: t.surfaceInset },
  // all of a line but its box leads to its page
  goes: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    padding: 0,
    paddingInlineEnd: 11,
    borderWidth: 0,
    font: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${t.focusRing}` },
    cursor: 'pointer',
  },
  goesOn: { flexShrink: 0, color: t.mutedForeground, opacity: 0.8 },
  name: {
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    fontWeight: 600,
    color: t.foreground,
    overflowWrap: 'anywhere',
  },
  settled: { fontWeight: 500 },
  nameLink: {
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textDecorationColor: `color-mix(in oklab, ${t.foreground} 28%, transparent)`,
    textUnderlineOffset: 4,
  },
  hint: { fontSize: 13, lineHeight: '19px', color: t.mutedForeground },
  end: { flexShrink: 0, paddingInline: '8px 15px', fontSize: 12.5, color: t.mutedForeground },
  endGoes: { paddingInline: '4px 7px' },
  chevron: { marginInlineEnd: 6 },
  turned: { transform: 'rotate(180deg)' },
  out: { opacity: 0.55 },
  off: { color: t.mutedForeground, opacity: 0.7 },
  // what one of them comes to, under its own line
  whole: { paddingBlockEnd: 4 },
  keys: {
    display: { default: 'flex', ':not(:has(button, a))': 'none' },
    gap: 8,
    paddingBlock: '10px 12px',
    paddingInline: 15,
  },
})

/** how one of them came out, where a box was before */
function Mark({
  line: { state },
  words,
}: {
  line: LineEntry
  words: { readonly done: string; readonly left: string }
}) {
  if (state === 'left')
    return <MinusIcon size={15} aria-label={words.left} {...stylex.props(s.off)} />
  if (state === 'done')
    return <CheckIcon size={15} aria-label={words.done} {...stylex.props(shared.ok)} />
  if (state === 'failed')
    return (
      <CircleAlertIcon size={15} aria-label={m.standingFailed()} {...stylex.props(shared.due)} />
    )
  return null
}

// The things a card is about when there are several: a box beside each for as
// long as it waits, with what somebody has to know to leave it ticked, and
// what came of each afterwards. One pair of keys under them is for all that
// are ticked. Where each can be decided on by itself its line leads to its
// page, and it is decided there while the others wait.
export function CardLines({
  entry,
  expanded,
  out,
  onTurn,
  looking,
  lookAt,
  tell,
}: {
  entry: ChangeEntry
  expanded: boolean
  /** the lines the reader took out, from 1 */
  out: ReadonlySet<number>
  /** takes one out or puts it back; null while they are being carried out */
  onTurn: ((line: number) => void) | null
  /** the one that is open on its page */
  looking: number | null
  lookAt: (line: number) => (() => void) | null
  tell: Tell
}) {
  const { status, lines, component } = entry
  const words = entry.words ?? { done: m.standingDone(), left: m.lineLeft() }
  const [open, unfold] = useState<ReadonlySet<number>>(new Set())
  const turn = (at: number) => {
    const next = new Set(open)
    if (!next.delete(at)) next.add(at)
    unfold(next)
  }
  // folded, a card that is over keeps what came of it in sight
  const shown = lines
    .map((line, index) => ({ line, at: index + 1 }))
    .filter(({ line }) => expanded || status === 'done' || line.outcome || line.state === 'done')
  if (!shown.length) return null
  return (
    <ul {...stylex.props(s.lines)}>
      {shown.map(({ line, at }) => {
        const { object, outcome, facts, state } = line
        const { name } = object
        const waiting = state === 'waiting'
        const gone = waiting ? out.has(at) : state === 'left'
        const unfolded = open.has(at)
        const drawn = { entry, line, tell }
        const look = lookAt(at)
        const told = (
          <>
            {outcome && (
              <div {...stylex.props(s.hint, state === 'failed' && shared.due)}>{outcome}</div>
            )}
            {expanded && (
              <div {...stylex.props(s.hint)}>
                <CardPart part="summary" {...drawn} />
              </div>
            )}
          </>
        )
        // a card whose others still wait says how each of its lines came out
        const said =
          looking === at
            ? m.lookedAt()
            : state === 'left' || (state === 'done' && status !== 'done')
              ? words[state]
              : null
        return (
          <li
            key={at}
            data-testid="assistant-line"
            data-left={gone || undefined}
            {...stylex.props(s.line, looking === at && s.here)}
          >
            <div {...stylex.props(s.head, !expanded && s.brief)}>
              <span {...stylex.props(s.mark)}>
                {waiting ? (
                  <Checkbox
                    checked={!gone}
                    disabled={onTurn === null}
                    aria-label={name}
                    {...stylex.props(s.tick)}
                    onCheckedChange={() => onTurn?.(at)}
                  />
                ) : (
                  <Mark line={line} words={words} />
                )}
              </span>
              {look ? (
                <button
                  type="button"
                  aria-current={looking === at || undefined}
                  onClick={look}
                  {...stylex.props(s.goes)}
                >
                  <span {...stylex.props(s.words, gone && s.out)}>
                    <span {...stylex.props(s.name)}>{name}</span>
                    {told}
                  </span>
                  {said !== null && <span {...stylex.props(s.end, s.endGoes)}>{said}</span>}
                  <ChevronRightIcon size={17} aria-hidden {...stylex.props(s.goesOn)} />
                </button>
              ) : (
                <>
                  <span {...stylex.props(s.words, gone && s.out)}>
                    <ThingLink
                      object={object}
                      xstyle={[[s.name, !waiting && s.settled], s.nameLink]}
                    >
                      {name}
                    </ThingLink>
                    {told}
                  </span>
                  {said !== null && <span {...stylex.props(s.end)}>{said}</span>}
                </>
              )}
              {expanded && component && !look && !(entry.apart && line.detail) && (
                <IconAct
                  small
                  label={unfolded ? m.foldLine({ name }) : m.unfoldLine({ name })}
                  aria-expanded={unfolded}
                  xstyle={s.chevron}
                  onPress={() => turn(at)}
                >
                  <ChevronDownIcon size={17} {...stylex.props(unfolded && s.turned)} />
                </IconAct>
              )}
            </div>
            {expanded && !component && facts.length > 0 && (
              <Rows>
                {facts.map(({ label, value }) => (
                  <Row key={label} name={label}>
                    {value}
                  </Row>
                ))}
              </Rows>
            )}
            {expanded && unfolded && (
              <div {...stylex.props(s.whole, gone && s.out)}>
                <CardPart part="contents" {...drawn} />
                <div {...stylex.props(s.keys)}>
                  <CardPart part="keys" {...drawn} />
                </div>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
