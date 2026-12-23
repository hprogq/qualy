import { Suspense, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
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
import { Skeleton } from '@qualy/ui/skeleton'
import { Spinner } from '@qualy/ui/spinner'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { assistantCards, type AssistantCardContext } from '@qualy/ui-contract'
import { PluginSurface, useHydrating } from '@qualy/web-runtime'
import * as m from '#messages'
import type { ChangeEntry, ChangeStatus } from '../view.ts'
import { cardOf } from './card-context.ts'
import { icon } from './controls.tsx'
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
  body: { marginTop: 12 },
  loading: { height: 64, borderRadius: 8 },
  words: { margin: 0, marginTop: 12, fontSize: 13, lineHeight: 1.6 },
  warn: { color: t.warningForeground },
  aside: { color: t.mutedForeground },
  allowed: { gap: 12, marginTop: 12, justifyContent: 'space-between' },
  allowedWords: { fontSize: 13, lineHeight: 1.5, color: t.surfaceMutedForeground },
  allowedKey: { flexShrink: 0 },
  link: {
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: t.foreground,
    font: 'inherit',
    textDecoration: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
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

/** stands where the contents should be, for as long as nobody can read them */
function Unread({ tell, children }: { tell: (unread: boolean) => void; children?: ReactNode }) {
  useLayoutEffect(() => {
    tell(true)
    return () => tell(false)
  }, [tell])
  return children
}

// One change the assistant asked to make: what is done to what, what comes of
// it, and the reader's say in it. The contents are the plugin's that declared
// the operation; everything that decides is drawn here, the same for all.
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
  /** the open page holds changes to the same thing that nobody saved */
  unsaved: boolean
  /** what the reader said, while it is being carried out */
  deciding: Choice | null
  revoking: boolean
  /** it is being looked at on the page of its object, and is decided there */
  reviewing: boolean
  onReview: (() => void) | null
  onDecide: (choice: Choice) => void
  /** takes back what a card allowed for the conversation */
  onRevoke: (change: number) => void
}) {
  const { object, operation, status, choices } = entry
  const waiting = status === 'pending'
  const [unfolded, unfold] = useState(false)
  const [unread, tell] = useState(false)
  const expanded = waiting || unfolded
  const root = useRef<HTMLElement>(null)
  const decide = (choice: Choice) => {
    // the keys go away under the finger that pressed one
    root.current?.focus({ preventScroll: true })
    onDecide(choice)
  }
  const held = unsaved ? m.heldUnsaved({ name: object.name }) : unread ? m.heldUnread() : null
  const drawn = { entry, reviewing, onReview: waiting ? onReview : null, tell }
  return (
    <section
      ref={root}
      tabIndex={-1}
      aria-label={`${operation} ${object.name}`}
      data-testid="assistant-card"
      data-status={status}
      {...stylex.props(shared.box, shared.holding, s.card)}
    >
      <div {...stylex.props(shared.row, s.head)}>
        <span {...stylex.props(shared.fx, s.mark)}>
          <NamedIcon name={object.icon} className={stylex.props(s.glyph).className} />
        </span>
        <span {...stylex.props(shared.chipWords, shared.grow)}>
          <span {...stylex.props(shared.row, s.naming)}>
            <ThingLink object={object} xstyle={[[shared.clip, s.name], s.nameLink]}>
              {object.name}
            </ThingLink>
            {object.version && <span {...stylex.props(s.version)}>{object.version}</span>}
          </span>
          <span {...stylex.props(s.detail)}>{operation}</span>
        </span>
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
      {expanded && <Part part="contents" {...drawn} />}
      {expanded && (
        <Facts
          columns={1}
          xstyle={shared.facts}
          items={[
            ...(entry.component ? [] : entry.facts),
            { label: m.cardNote(), value: entry.note },
            { label: m.cardUndo(), value: entry.undo ?? m.cardFinal() },
            ...(entry.shared ? [{ label: m.cardReach(), value: m.cardShared() }] : []),
          ]}
        />
      )}
      <Part part="keys" {...drawn} />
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

/**
 * What the change comes to and what can be done with it, in the words and
 * shapes of whoever declared it. Keys that do not come up are not missed: the
 * contents say so already.
 */
function Part({
  part,
  entry,
  reviewing,
  onReview,
  tell,
}: {
  part: AssistantCardContext['part']
  entry: ChangeEntry
  reviewing: boolean
  onReview: (() => void) | null
  tell: (unread: boolean) => void
}) {
  // There with the first frame, it is waited for, as the rest of the frame
  // is. A card that arrives later holds its own place until it can be read.
  const hydrating = useHydrating()
  const [first] = useState(hydrating)
  if (!entry.component) return null
  const contents = part === 'contents'
  const missing = (retry?: () => void) =>
    contents && (
      <Unread tell={tell}>
        <p {...stylex.props(s.words, s.aside)}>
          {m.cardUnread()}{' '}
          {retry && (
            <button type="button" {...stylex.props(s.link)} onClick={retry}>
              {m.retry()}
            </button>
          )}
        </p>
      </Unread>
    )
  const loading = contents && (
    <Unread tell={tell}>
      <Skeleton {...stylex.props(s.body, s.loading)} />
    </Unread>
  )
  const drawn = (
    <PluginSurface
      surface={{ kind: 'slot', slot: assistantCards.key, id: entry.component }}
      props={{ context: { ...cardOf(entry), part, reviewing, review: onReview } }}
      waitForFirstPaint
      loading={loading}
      fallback={missing}
      missing={missing()}
    />
  )
  return first ? drawn : <Suspense fallback={loading}>{drawn}</Suspense>
}

/** the key that lets it happen, with the ways to be asked less often beside it */
function Allow({
  name,
  operation,
  choices,
  off,
  busy,
  onAllow,
}: {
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
        {m.permitAllow()}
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
