import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronDownIcon, CircleAlertIcon, MinusIcon } from 'lucide-react'
import { Checkbox } from '@qualy/ui/checkbox'
import { Facts } from '@qualy/ui/screen'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { ChangeEntry, LineEntry } from '../view.ts'
import { CardPart, type Tell } from './CardPart.tsx'
import { icon } from './controls.tsx'
import { shared } from './shared.styles.ts'
import { ThingLink } from './Steps.tsx'

const s = stylex.create({
  lines: { listStyle: 'none', margin: 0, marginTop: 12, padding: 0 },
  line: {
    paddingBlock: 9,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: t.border,
    borderBottomWidth: { default: 0, ':last-child': 1 },
    borderBottomStyle: 'solid',
    borderBottomColor: t.border,
  },
  // what came of them, one name under the other and nothing after them
  brief: { paddingBlock: 0, borderBottomWidth: 0, borderTopWidth: 0 },
  // whatever stands beside a name stands beside its first line
  head: { gap: 10, alignItems: 'flex-start', minHeight: 28 },
  tick: { flexShrink: 0, marginTop: 6, cursor: 'pointer' },
  mark: { flexShrink: 0, width: 16, height: 16, marginTop: 6, color: t.mutedForeground },
  done: { color: t.successForeground },
  wrong: { color: t.warningForeground },
  name: { fontWeight: 500, lineHeight: '20px', color: t.foreground },
  nameLink: {
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 3,
  },
  whole: { paddingBlock: 4, overflowWrap: 'anywhere' },
  aside: { flexShrink: 0, fontSize: 12, lineHeight: '28px', color: t.mutedForeground },
  outcome: { fontSize: 13, lineHeight: 1.6, color: t.mutedForeground },
  // under the name, whatever stands before it
  body: { paddingInlineStart: 26 },
  facts: { marginTop: 4 },
  turned: { transform: 'rotate(180deg)' },
  out: { opacity: 0.55 },
})

/** how one of them came out, where a box was before */
function Mark({ line: { left, outcome }, status }: { line: LineEntry; status: string }) {
  if (left) return <MinusIcon size={16} aria-label={m.lineLeft()} {...stylex.props(s.mark)} />
  if (status === 'done')
    return <CheckIcon size={16} aria-label={m.standingDone()} {...stylex.props(s.mark, s.done)} />
  if (status === 'failed' && outcome)
    return (
      <CircleAlertIcon
        size={16}
        aria-label={m.standingFailed()}
        {...stylex.props(s.mark, s.wrong)}
      />
    )
  return <span aria-hidden {...stylex.props(s.mark)} />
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
            {...stylex.props(s.line, !expanded && s.brief)}
          >
            <div {...stylex.props(shared.row, s.head)}>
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
              <span {...stylex.props(shared.grow, s.whole, gone && s.out)}>
                <ThingLink object={object} xstyle={[s.name, s.nameLink]}>
                  {name}
                </ThingLink>
              </span>
              {left && <span {...stylex.props(s.aside)}>{m.lineLeft()}</span>}
              {expanded &&
                component &&
                icon(
                  unfolded ? m.foldLine({ name }) : m.unfoldLine({ name }),
                  <ChevronDownIcon size={16} {...stylex.props(unfolded && s.turned)} />,
                  () => turn(at),
                )}
            </div>
            <div {...stylex.props(s.body, gone && s.out)}>
              {outcome && (
                <span {...stylex.props(s.outcome, status === 'failed' && s.wrong)}>{outcome}</span>
              )}
              {expanded && !component && facts.length > 0 && (
                <Facts columns={1} xstyle={s.facts} items={facts} />
              )}
              {expanded && <CardPart part="summary" {...drawn} />}
              {expanded && unfolded && <CardPart part="contents" {...drawn} />}
              {expanded && unfolded && <CardPart part="keys" {...drawn} />}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
