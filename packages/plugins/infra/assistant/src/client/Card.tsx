import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { NamedIcon } from '@qualy/ui/named-icon'
import { Facts } from '@qualy/ui/screen'
import { Spinner } from '@qualy/ui/spinner'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { ChangeEntry, ChangeStatus } from '../view.ts'
import { CardLines } from './CardLines.tsx'
import { CardPart } from './CardPart.tsx'
import { icon } from './controls.tsx'
import { useTakenOut } from './dock-state.ts'
import { shared } from './shared.styles.ts'
import { ThingLink } from './Steps.tsx'

const s = stylex.create({
  card: { outlineStyle: 'none' },
  head: { gap: 10 },
  mark: { height: 36, width: 36, borderRadius: 10 },
  glyph: { width: 18, height: 18 },
  naming: { gap: 8, alignItems: 'baseline' },
  name: { fontWeight: 500, lineHeight: 1.45, color: t.foreground },
  nameLink: {
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 3,
  },
  version: { flexShrink: 0, fontSize: 12, color: t.mutedForeground },
  detail: { fontSize: 12, lineHeight: 1.5, color: t.mutedForeground },
  turned: { transform: 'rotate(180deg)' },
  words: { margin: 0, marginTop: 12, fontSize: 13, lineHeight: 1.6 },
  warn: { color: t.warningForeground },
  allowed: { gap: 12, marginTop: 12, justifyContent: 'space-between' },
  allowedWords: { fontSize: 13, lineHeight: 1.5, color: t.surfaceMutedForeground },
  allowedKey: { flexShrink: 0 },
  // One key in two halves: what it does, and what else it could do. The word
  // stands in the middle of the whole key, as it does on the one beside it.
  joined: { display: 'flex' },
  half: { flexGrow: 1, minWidth: 0 },
  joint: { borderStartEndRadius: 0, borderEndEndRadius: 0, paddingInlineStart: 44 },
  more: {
    flexShrink: 0,
    width: 32,
    paddingInline: 0,
    borderStartStartRadius: 0,
    borderEndStartRadius: 0,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: 'color-mix(in oklab, currentColor 28%, transparent)',
  },
  // a thing's name can be long, and may have no place to break
  choices: { overflowWrap: 'anywhere' },
})

/** what the reader may say to a change */
export type Choice = 'once' | 'object' | 'operation' | 'decline'
export interface Said {
  readonly choice: Choice
  /** the lines they took out of it first, from 1 */
  readonly leaveOut?: readonly number[]
}

const SAID: Record<ChangeStatus, () => string> = {
  pending: m.status_pending,
  done: m.status_done,
  failed: m.status_failed,
  moved: m.status_moved,
  declined: m.status_declined,
  withdrawn: m.status_withdrawn,
  replaced: m.status_replaced,
  expired: m.status_expired,
}

// One change the assistant asked to make: what is done to what, what comes of
// it, and the reader's say in it. The contents are the plugin's that declared
// the operation; everything that decides is drawn here, the same for all.
//
// It is headed by the one thing it is about. About several, it is headed by
// what is done to them, and they stand below it line by line.
export function Card({
  entry,
  unsaved,
  deciding,
  revoking,
  reviewing,
  onReview,
  onDecide,
  onRevoke,
}: {
  entry: ChangeEntry
  /** what the open page holds changes to that nobody saved, if this is about it as well */
  unsaved: string | null
  /** what the reader said, while it is being carried out */
  deciding: Choice | null
  revoking: boolean
  /** it is being looked at on the page of its object, and is decided there */
  reviewing: boolean
  onReview: (() => void) | null
  onDecide: (said: Said) => void
  /** takes back what a card allowed for the conversation */
  onRevoke: (change: number) => void
}) {
  const { operation, status, choices, lines } = entry
  const [only] = lines
  const { object } = only
  const count = lines.length
  const several = count > 1
  const waiting = status === 'pending'
  const [unfolded, unfold] = useState(false)
  /** how many parts of it nobody can read for now */
  const [unread, tell] = useState(0)
  const [out, turn] = useTakenOut(entry.id)
  const kept = count - (waiting ? out.size : lines.filter(({ left }) => left).length)
  const expanded = waiting || unfolded
  const root = useRef<HTMLElement>(null)
  const decide = (choice: Choice) => {
    // the keys go away under the finger that pressed one
    root.current?.focus({ preventScroll: true })
    onDecide(choice === 'decline' ? { choice } : { choice, leaveOut: [...out] })
  }
  const held = unsaved
    ? m.heldUnsaved({ name: unsaved })
    : unread
      ? m.heldUnread()
      : kept === 0
        ? m.heldNone()
        : null
  const drawn = {
    entry,
    line: only,
    reviewing,
    onReview: waiting ? onReview : null,
    tell,
  }
  return (
    <section
      ref={root}
      tabIndex={-1}
      aria-label={several ? m.cardSeveral({ operation, count }) : `${operation} ${object.name}`}
      data-testid="assistant-card"
      data-status={status}
      {...stylex.props(shared.box, shared.holding, s.card)}
    >
      <div {...stylex.props(shared.row, s.head)}>
        <span {...stylex.props(shared.fx, s.mark)}>
          <NamedIcon name={object.icon} className={stylex.props(s.glyph).className} />
        </span>
        {several ? (
          <span {...stylex.props(shared.chipWords, shared.grow)}>
            <span {...stylex.props(s.name)}>{operation}</span>
            <span {...stylex.props(s.detail)}>
              {kept === count || (!waiting && status !== 'done')
                ? m.cardCount({ count })
                : waiting
                  ? m.cardKept({ count, kept })
                  : m.cardDone({ count, kept })}
            </span>
          </span>
        ) : (
          <span {...stylex.props(shared.chipWords, shared.grow)}>
            <span {...stylex.props(shared.row, s.naming)}>
              <ThingLink object={object} xstyle={[[shared.clip, s.name], s.nameLink]}>
                {object.name}
              </ThingLink>
              {object.version && <span {...stylex.props(s.version)}>{object.version}</span>}
            </span>
            <span {...stylex.props(s.detail)}>{operation}</span>
          </span>
        )}
        <span
          {...stylex.props(
            shared.badge,
            status === 'done' && shared.green,
            waiting && shared.amber,
          )}
        >
          {SAID[status]()}
        </span>
        {!waiting &&
          icon(
            unfolded ? m.fold() : m.unfold(),
            <ChevronDownIcon size={16} {...stylex.props(unfolded && s.turned)} />,
            () => unfold(!unfolded),
          )}
      </div>
      {entry.outcome && (
        <p {...stylex.props(s.words, status === 'failed' && s.warn)}>{entry.outcome}</p>
      )}
      {several ? (
        <CardLines
          entry={entry}
          expanded={expanded}
          out={out}
          onTurn={deciding === null ? turn : null}
          tell={tell}
        />
      ) : (
        expanded && <CardPart part="contents" {...drawn} />
      )}
      {expanded && (
        <Facts
          columns={1}
          xstyle={shared.facts}
          items={[
            ...(several || entry.component ? [] : only.facts),
            { label: m.cardNote(), value: entry.note },
            { label: m.cardUndo(), value: entry.undo ?? m.cardFinal() },
            ...(entry.shared ? [{ label: m.cardReach(), value: m.cardShared() }] : []),
          ]}
        />
      )}
      {!several && <CardPart part="keys" {...drawn} />}
      {entry.by === 'grant' && (
        <Allowed words={m.byGrant()} change={entry.under} pending={revoking} revoke={onRevoke} />
      )}
      {entry.grant && (
        <Allowed
          words={
            entry.grant === 'object'
              ? m.grantObject({ operation, name: object.name })
              : m.grantOperation({ operation })
          }
          change={entry.change}
          pending={revoking}
          revoke={onRevoke}
        />
      )}
      {waiting && !reviewing && (
        <>
          {held && (
            <p role="status" {...stylex.props(s.words, s.warn)}>
              {held}
            </p>
          )}
          <div {...stylex.props(shared.cardActions)}>
            <Button
              size="sm"
              variant="outline"
              disabled={deciding !== null}
              {...stylex.props(shared.cardKey)}
              onClick={() => decide('decline')}
            >
              {m.permitDecline()}
            </Button>
            <Allow
              words={several ? m.permitAllowSome({ count: kept }) : m.permitAllow()}
              name={object.name}
              operation={operation}
              choices={choices}
              off={deciding !== null || held !== null}
              busy={deciding !== null && deciding !== 'decline'}
              onAllow={decide}
            />
          </div>
        </>
      )}
    </section>
  )
}

/** the key that lets it happen, with the ways to be asked less often beside it */
function Allow({
  words,
  name,
  operation,
  choices,
  off,
  busy,
  onAllow,
}: {
  words: string
  name: string
  operation: string
  choices: ChangeEntry['choices']
  off: boolean
  busy: boolean
  onAllow: (choice: Choice) => void
}) {
  const more = choices.length > 0
  const root = useRef<HTMLSpanElement>(null)
  // the list is as wide as the two keys it hangs from, so it never leaves the card
  const [width, setWidth] = useState(0)
  return (
    <span ref={root} {...stylex.props(s.joined)}>
      <Button
        size="sm"
        disabled={off}
        aria-busy={busy}
        {...stylex.props(shared.cardKey, s.half, more && s.joint)}
        onClick={() => onAllow('once')}
      >
        {busy && <Spinner />}
        {words}
      </Button>
      {more && (
        <DropdownMenu
          align="end"
          width={width}
          onOpenChange={(open) => open && setWidth(root.current!.parentElement!.offsetWidth)}
        >
          <DropdownMenuTrigger asChild>
            <Button
              size="sm"
              disabled={off}
              aria-label={m.allowMore()}
              title={m.allowMore()}
              {...stylex.props(shared.cardKey, s.more)}
            >
              <ChevronDownIcon size={14} aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent {...stylex.props(s.choices)}>
            <DropdownMenuItem onSelect={() => onAllow('once')}>{m.allowOnce()}</DropdownMenuItem>
            {choices.map((choice) => (
              <DropdownMenuItem key={choice} onSelect={() => onAllow(choice)}>
                {choice === 'object'
                  ? m.allowObject({ operation, name })
                  : m.allowOperation({ operation })}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </span>
  )
}

/** what was allowed for the whole conversation, and how to take it back */
function Allowed({
  words,
  change,
  pending,
  revoke,
}: {
  words: string
  /** the card it was allowed on; null once it was taken back */
  change: number | null
  pending: boolean
  revoke: (change: number) => void
}) {
  return (
    <div data-testid="assistant-granted" {...stylex.props(shared.row, s.allowed)}>
      <span {...stylex.props(s.allowedWords)}>{words}</span>
      {change !== null && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          {...stylex.props(s.allowedKey)}
          onClick={() => revoke(change)}
        >
          {m.revoke()}
        </Button>
      )}
    </div>
  )
}
