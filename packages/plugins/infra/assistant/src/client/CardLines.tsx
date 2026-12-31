import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronDownIcon, CircleAlertIcon, MinusIcon } from 'lucide-react'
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
function Mark({ line: { left, outcome }, status }: { line: LineEntry; status: string }) {
  if (left) return <MinusIcon size={15} aria-label={m.lineLeft()} {...stylex.props(s.off)} />
  if (status === 'done')
    return <CheckIcon size={15} aria-label={m.standingDone()} {...stylex.props(shared.ok)} />
  if (status === 'failed' && outcome)
    return (
      <CircleAlertIcon size={15} aria-label={m.standingFailed()} {...stylex.props(shared.due)} />
    )
  return null
}

// The things a card is about when there are several: a box beside each for as
// long as it waits, with what somebody has to know to leave it ticked, and
// what came of each afterwards. All of them are done together or none is, so
// there is one pair of keys under them and none beside each.
export function CardLines({
  entry,
  expanded,
  out,
  onTurn,
  tell,
}: {
  entry: ChangeEntry
  expanded: boolean
  /** the lines the reader took out, from 1 */
  out: ReadonlySet<number>
  /** takes one out or puts it back; null while they are being carried out */
  onTurn: ((line: number) => void) | null
  tell: Tell
}) {
  const { status, lines, component } = entry
  const waiting = status === 'pending'
  const [open, unfold] = useState<ReadonlySet<number>>(new Set())
  const turn = (at: number) => {
    const next = new Set(open)
    if (!next.delete(at)) next.add(at)
    unfold(next)
  }
  // folded, a card that is over keeps what came of it in sight
  const shown = lines
    .map((line, index) => ({ line, at: index + 1 }))
    .filter(({ line }) => expanded || status === 'done' || line.outcome)
  if (!shown.length) return null
  return (
    <ul {...stylex.props(s.lines)}>
      {shown.map(({ line, at }) => {
        const { object, outcome, facts, left } = line
        const { name } = object
        const gone = waiting ? out.has(at) : left
        const unfolded = open.has(at)
        const drawn = { entry, line, tell }
        return (
          <li
            key={at}
            data-testid="assistant-line"
            data-left={gone || undefined}
            {...stylex.props(s.line)}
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
                  <Mark line={line} status={status} />
                )}
              </span>
              <span {...stylex.props(s.words, gone && s.out)}>
                <ThingLink object={object} xstyle={[[s.name, !waiting && s.settled], s.nameLink]}>
                  {name}
                </ThingLink>
                {outcome && (
                  <div {...stylex.props(s.hint, status === 'failed' && shared.due)}>{outcome}</div>
                )}
                {expanded && (
                  <div {...stylex.props(s.hint)}>
                    <CardPart part="summary" {...drawn} />
                  </div>
                )}
              </span>
              {left && <span {...stylex.props(s.end)}>{m.lineLeft()}</span>}
              {expanded && component && (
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
