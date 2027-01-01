import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  ChevronDownIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleXIcon,
  ClockAlertIcon,
  RefreshCwIcon,
  ReplaceIcon,
  TriangleAlertIcon,
  Undo2Icon,
  UsersRoundIcon,
} from 'lucide-react'
import { AiStar } from '@qualy/ui/ai-star'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { NamedIcon } from '@qualy/ui/named-icon'
import { Spinner } from '@qualy/ui/spinner'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { ChangeEntry, ChangeStatus } from '../view.ts'
import { Row, Rows } from './card-kit.tsx'
import { CardLines } from './CardLines.tsx'
import { CardPart } from './CardPart.tsx'
import { IconAct } from './controls.tsx'
import { useTakenOut } from './dock-state.ts'
import { shared } from './shared.styles.ts'
import { ThingLink } from './Steps.tsx'

const s = stylex.create({
  nameLink: {
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textDecorationColor: `color-mix(in oklab, ${t.foreground} 28%, transparent)`,
    textUnderlineOffset: 4,
  },
  version: { flexShrink: 0, marginInlineStart: -3, fontSize: 12.5, color: t.mutedForeground },
  // ---- what the assistant says of it, and what the system knows
  about: {
    display: 'grid',
    gap: 5,
    paddingBlock: '11px 12px',
    paddingInline: 15,
    fontSize: 13,
    lineHeight: '20px',
    color: t.mutedForeground,
  },
  aboutLine: { display: 'flex', gap: 12, margin: 0, textWrap: 'var(--q-tidy-wrap)' },
  aboutIcon: { flexShrink: 0, marginBlockStart: 3 },
  star: { marginBlockStart: 2 },
  ai: { color: t.surfaceMutedForeground },
  held: {
    margin: 0,
    paddingBlock: '10px 0',
    paddingInline: 15,
    fontSize: 13,
    lineHeight: '20px',
    color: t.warningForeground,
  },
  heldFoot: { borderBlockStartWidth: 0 },
  said: {
    fontSize: { default: 13, [breakpoints.phone]: 13.5 },
    color: t.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
    width: { default: null, [breakpoints.phone]: '100%' },
  },
  // ---- decided, it is one line
  past: {
    height: { default: 44, [breakpoints.phone]: 50 },
    gap: 11.5,
    paddingInline: '13.5px 5px',
  },
  pastName: { fontWeight: 500 },
  // what was done is said in full; a long name gives way
  pastAct: {
    maxWidth: '45%',
    flexShrink: 0,
    fontSize: 13,
    color: t.mutedForeground,
  },
  stands: { flexShrink: 0, marginInlineStart: 'auto', fontSize: 13, color: t.mutedForeground },
  off: { color: t.mutedForeground, opacity: 0.7 },
  why: {
    margin: 0,
    marginBlockStart: -5,
    paddingBlockEnd: 12,
    paddingInline: '42px 15px',
    fontSize: 13,
    lineHeight: '20px',
    color: t.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  turned: { transform: 'rotate(180deg)' },
  // keys the plugin has for what came of it; with none there is no foot
  keysFoot: { display: { default: 'flex', ':not(:has(button, a))': 'none' } },
  keys: { display: 'contents' },
  // One key in two halves: what it does, and what else it could do
  joined: {
    display: 'flex',
    flexGrow: { default: null, [breakpoints.phone]: 1 },
    flexBasis: { default: null, [breakpoints.phone]: 'calc(50% - 4px)' },
  },
  joint: { borderStartEndRadius: 0, borderEndEndRadius: 0, paddingInlineEnd: 11 },
  more: {
    width: { default: 32, [breakpoints.phone]: 44 },
    height: { default: 34, [breakpoints.phone]: 44 },
    flexShrink: 0,
    paddingInline: 0,
    borderStartStartRadius: 0,
    borderEndStartRadius: 0,
    borderStartEndRadius: 9,
    borderEndEndRadius: 9,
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

const SETTLED: Record<
  Exclude<ChangeStatus, 'pending'>,
  {
    readonly icon: typeof CircleCheckIcon
    readonly how: 'ok' | 'bad' | 'off'
    readonly says: () => string
  }
> = {
  done: { icon: CircleCheckIcon, how: 'ok', says: m.status_done },
  failed: { icon: CircleAlertIcon, how: 'bad', says: m.status_failed },
  moved: { icon: RefreshCwIcon, how: 'bad', says: m.status_moved },
  declined: { icon: CircleXIcon, how: 'off', says: m.status_declined },
  withdrawn: { icon: Undo2Icon, how: 'off', says: m.status_withdrawn },
  replaced: { icon: ReplaceIcon, how: 'off', says: m.status_replaced },
  expired: { icon: ClockAlertIcon, how: 'off', says: m.status_expired },
}

// One change the assistant asked to make: what is done to what, what comes of
// it, and the reader's say in it. The contents are the plugin's that declared
// the operation; everything that decides is drawn here, the same for all.
//
// It stands whole for as long as it waits. Once it is settled it is one line,
// and says why where that has to be known.
export function Card({
  entry,
  unsaved,
  deciding,
  revoking,
  looking,
  lookAt,
  onDecide,
  onRevoke,
}: {
  entry: ChangeEntry
  /** the things of it the open page holds changes to that nobody saved, from 1 */
  unsaved: readonly number[]
  /** what the reader said, of all that waits or of one thing, while it is being carried out */
  deciding: (Pick<Said, 'choice'> & { readonly only?: number | undefined }) | null
  revoking: boolean
  /** the one that is being looked at on its page */
  looking: number | null
  /** opens one on its page, where there is more to see of it */
  lookAt: (line: number) => (() => void) | null
  onDecide: (said: Said) => void
  /** takes back what a card allowed for the conversation */
  onRevoke: (change: number) => void
}) {
  const { operation, status, choices, lines, words } = entry
  const [only] = lines
  const { object } = only
  const count = lines.length
  const several = count > 1
  const waiting = status === 'pending'
  // a change to what is there is decided on its page while it is looked at
  // there; what is only proposed is the same on its card and on its page
  const reviewing = looking !== null && !entry.apart
  const [unfolded, unfold] = useState(false)
  /** how many parts of it nobody can read for now */
  const [unread, tell] = useState(0)
  const [out, turn] = useTakenOut(entry.id)
  /** what this card would do now: the things that wait and are left on it */
  const open = lines.flatMap(({ state }, at) => (state === 'waiting' ? [at + 1] : []))
  const wanted = open.filter((line) => !out.has(line))
  const kept = waiting ? wanted.length : lines.filter(({ state }) => state === 'done').length
  const expanded = waiting || unfolded
  const root = useRef<HTMLElement>(null)
  const decide = (choice: Choice) => {
    // the keys go away under the finger that pressed one
    root.current?.focus({ preventScroll: true })
    onDecide(
      choice === 'decline'
        ? { choice }
        : { choice, leaveOut: open.filter((line) => out.has(line)) },
    )
  }
  // what cannot be read says so itself, where it should stand
  const inTheWay = unsaved.find((line) => wanted.includes(line))
  const held =
    inTheWay === undefined ? null : m.heldUnsaved({ name: lines[inTheWay - 1]!.object.name })
  const drawn = {
    entry,
    line: only,
    reviewing,
    onReview: waiting ? lookAt(1) : null,
    tell,
  }
  const body = (
    <>
      {several ? (
        <CardLines
          entry={entry}
          expanded={expanded}
          out={out}
          onTurn={deciding === null ? turn : null}
          looking={looking}
          lookAt={lookAt}
          tell={tell}
        />
      ) : (
        expanded && (
          <>
            <CardPart part="contents" {...drawn} />
            {!entry.component && only.facts.length > 0 && (
              <Rows>
                {only.facts.map(({ label, value }) => (
                  <Row key={label} name={label}>
                    {value}
                  </Row>
                ))}
              </Rows>
            )}
          </>
        )
      )}
      {expanded && <About entry={entry} waiting={waiting} />}
    </>
  )
  const label = several ? m.cardSeveral({ operation, count }) : `${operation} ${object.name}`
  const frame = {
    ref: root,
    tabIndex: -1,
    'aria-label': label,
    'data-testid': 'assistant-card',
    'data-status': status,
    ...stylex.props(shared.card),
  }
  if (!waiting) {
    const { icon: Mark, how, says } = SETTLED[status]
    return (
      <section {...frame}>
        <header {...stylex.props(shared.cardHead, s.past)}>
          <Mark
            size={17}
            aria-hidden
            {...stylex.props(
              how === 'ok' ? shared.ok : how === 'bad' ? shared.due : s.off,
              shared.cardIcon,
              how === 'ok' ? shared.ok : how === 'bad' ? shared.due : s.off,
            )}
          />
          {several ? (
            <span {...stylex.props(shared.cardName, shared.clip, s.pastName)}>{operation}</span>
          ) : (
            <ThingLink
              object={object}
              xstyle={[[shared.cardName, shared.clip, s.pastName], s.nameLink]}
            >
              {object.name}
            </ThingLink>
          )}
          <span {...stylex.props(shared.clip, s.pastAct)}>
            {several ? m.cardCount({ count }) : operation}
          </span>
          <span {...stylex.props(s.stands, how === 'bad' && shared.due)}>
            {status === 'declined' && words
              ? words.left
              : // some may be done whatever became of the rest
                kept > 0 && (status !== 'done' || kept < count)
                ? m.cardSome({ words: words?.done ?? m.status_done(), count: kept })
                : status === 'done' && words
                  ? words.done
                  : says()}
          </span>
          <IconAct
            small
            label={unfolded ? m.fold() : m.unfold()}
            aria-expanded={unfolded}
            onPress={() => unfold(!unfolded)}
          >
            <ChevronDownIcon size={16} {...stylex.props(unfolded && s.turned)} />
          </IconAct>
        </header>
        {entry.outcome && (
          <p {...stylex.props(s.why, how === 'bad' && shared.due)}>{entry.outcome}</p>
        )}
        {body}
        {entry.by === 'grant' && (
          <Granted words={m.byGrant()} change={entry.under} pending={revoking} revoke={onRevoke} />
        )}
        {entry.grant && (
          <Granted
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
        {!several && (
          <footer {...stylex.props(shared.foot, shared.rule, s.keysFoot)}>
            <CardPart part="keys" {...drawn} />
          </footer>
        )}
      </section>
    )
  }
  return (
    <section {...frame}>
      <header {...stylex.props(shared.cardHead)}>
        <NamedIcon name={object.icon} className={stylex.props(shared.cardIcon).className} />
        {several ? (
          <span {...stylex.props(shared.cardName, shared.clip)}>{operation}</span>
        ) : (
          <>
            <ThingLink object={object} xstyle={[[shared.cardName, shared.clip], s.nameLink]}>
              {object.name}
            </ThingLink>
            {object.version && <span {...stylex.props(s.version)}>{object.version}</span>}
          </>
        )}
        <span {...stylex.props(shared.cardAct)}>
          {several
            ? kept === open.length
              ? m.cardCount({ count })
              : m.cardKept({ count, kept })
            : operation}
        </span>
      </header>
      {body}
      {reviewing ? (
        <footer {...stylex.props(shared.foot, shared.rule)}>
          <span {...stylex.props(s.said)}>{m.onPage()}</span>
          <span {...stylex.props(shared.spring)} />
          <Button
            size="sm"
            variant="outline"
            disabled={deciding !== null}
            {...stylex.props(shared.act)}
            onClick={() => decide('decline')}
          >
            {m.giveUp()}
          </Button>
        </footer>
      ) : (
        <>
          {held && (
            <p role="status" {...stylex.props(s.held, shared.rule)}>
              {held}
            </p>
          )}
          <footer {...stylex.props(shared.foot, shared.rule, !!held && s.heldFoot)}>
            {kept === 0 ? (
              <span role="status" {...stylex.props(s.said)}>
                {m.heldNone()}
              </span>
            ) : (
              !several && (
                <span {...stylex.props(s.keys)}>
                  <CardPart part="keys" {...drawn} />
                </span>
              )
            )}
            <span {...stylex.props(shared.spring)} />
            <Button
              size="sm"
              variant="outline"
              disabled={deciding !== null}
              {...stylex.props(shared.act)}
              onClick={() => decide('decline')}
            >
              {words?.decline ?? m.permitDecline()}
            </Button>
            <Allow
              words={
                words?.allow[Math.max(kept, 1) - 1] ??
                (several && kept > 0 ? m.permitAllowSome({ count: kept }) : m.permitAllow())
              }
              name={object.name}
              operation={operation}
              choices={choices}
              off={deciding !== null || held !== null || unread > 0 || kept === 0}
              busy={
                deciding !== null && deciding.choice !== 'decline' && deciding.only === undefined
              }
              onAllow={decide}
            />
          </footer>
        </>
      )}
    </section>
  )
}

/** what the assistant says of it, how it is taken back, and who notices */
function About({ entry, waiting }: { entry: ChangeEntry; waiting: boolean }) {
  const { note, undo, affects } = entry
  return (
    <div {...stylex.props(s.about, shared.rule)}>
      {note && (
        <p {...stylex.props(s.aboutLine, s.ai)}>
          <span {...stylex.props(s.star)}>
            <AiStar size={15} />
          </span>
          <span>{note}</span>
        </p>
      )}
      {undo ? (
        <p {...stylex.props(s.aboutLine)}>
          <Undo2Icon size={15} aria-hidden {...stylex.props(s.aboutIcon)} />
          <span>{undo}</span>
        </p>
      ) : (
        <p {...stylex.props(s.aboutLine, waiting && shared.due)}>
          <TriangleAlertIcon size={15} aria-hidden {...stylex.props(s.aboutIcon)} />
          <span>{m.cardFinal()}</span>
        </p>
      )}
      {affects && (
        <p {...stylex.props(s.aboutLine)}>
          <UsersRoundIcon size={15} aria-hidden {...stylex.props(s.aboutIcon)} />
          <span>{affects}</span>
        </p>
      )}
    </div>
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
  // the list is as wide as the foot it hangs from allows, and never leaves the card
  const [width, setWidth] = useState(0)
  return (
    <span ref={root} {...stylex.props(s.joined)}>
      <Button
        size="sm"
        disabled={off}
        aria-busy={busy}
        {...stylex.props(shared.act, more && s.joint)}
        onClick={() => onAllow('once')}
      >
        {busy && <Spinner />}
        {words}
      </Button>
      {more && (
        <DropdownMenu
          align="end"
          width={width}
          onOpenChange={(open) =>
            open && setWidth(Math.min(300, root.current!.parentElement!.offsetWidth - 30))
          }
        >
          <DropdownMenuTrigger asChild>
            <Button
              size="sm"
              disabled={off}
              aria-label={m.allowMore()}
              title={m.allowMore()}
              {...stylex.props(s.more)}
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
function Granted({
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
    <div data-testid="assistant-granted" {...stylex.props(shared.foot, shared.rule)}>
      <span {...stylex.props(shared.grow, s.said)}>{words}</span>
      {change !== null && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          {...stylex.props(shared.act)}
          onClick={() => revoke(change)}
        >
          {m.revoke()}
        </Button>
      )}
    </div>
  )
}
