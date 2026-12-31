import { type KeyboardEvent, Suspense, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  ArrowDownUpIcon,
  ExternalLinkIcon,
  GripVerticalIcon,
  MenuIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react'
import type { QuestionBasisContext, QuestionBasisDesk } from '@qualy/plugin-assessment/surfaces'
import { IconKey } from '@qualy/ui/icon-key'
import { Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { useOrder } from '@qualy/ui/use-order'
import { Written } from '@qualy/ui/written'
import { LoadFailure, PageLink, useLoadFailure } from '@qualy/web-runtime'
import { type PointKind, POINT_LENGTH_MOST, POINTS_MOST } from '../../../question/words.ts'
import { AiKey } from '../../kit/Sparkle.tsx'
import { listOf, usePointLists } from '../../points/use-points.ts'
import type { HeldPoint } from '../goes-by.ts'
import { useRoundCharters } from '../use-bound.ts'
import { useDesk } from '../use-desk.ts'
import { DraftPoints } from '../windows/index.ts'
import { candidateOf, ruleOf } from '../written.ts'
import { nextPoint, useWriting } from './use-writing.ts'
import { basisPage } from './page.stylex.ts'
import * as m from '#messages'

// What only the reviewers of a question go by, one after another, written
// where they stand: Enter goes on to the next one, and one that nobody wrote
// anything in is none.

const EDGE = `1px solid ${tokens.divider}`

const styles = stylex.create({
  notes: {
    paddingBlock: { default: '30px 34px', [breakpoints.phone]: '0 28px' },
  },
  // in the hand it is one line under the two names: what they are for, and
  // what may be done with them
  head: {
    display: { default: 'grid', [breakpoints.phone]: 'flex' },
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    minHeight: { default: 0, [breakpoints.phone]: 46 },
    alignItems: 'center',
    gap: { default: 0, [breakpoints.phone]: 6 },
    paddingInline: {
      default: '32px 24px',
      [basisPage.close]: {
        default: '28px 16px',
        [breakpoints.phone]: layout.pageGutter,
      },
    },
    borderBlockEndWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  title: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    margin: 0,
    fontSize: 17,
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.008em',
  },
  count: {
    marginInlineStart: 8,
    fontWeight: 500,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  says: {
    order: { default: 0, [breakpoints.phone]: -1 },
    gridColumn: '1 / -1',
    minWidth: 0,
    flexGrow: 1,
    margin: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    textWrap: 'pretty',
    color: tokens.mutedForeground,
  },
  keys: { display: 'flex', flexShrink: 0, alignItems: 'center' },
  drafts: {
    height: { default: null, [breakpoints.phone]: 44 },
    paddingInline: { default: null, [breakpoints.phone]: 6 },
    fontSize: { default: null, [breakpoints.phone]: 15 },
  },
  sorts: {
    height: 44,
    paddingInline: '6px 0',
    borderWidth: 0,
    fontFamily: 'inherit',
    fontSize: 15,
    fontWeight: 600,
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  list: { marginBlockStart: { default: 26, [breakpoints.phone]: 20 } },
  heading: {
    margin: 0,
    paddingInline: {
      default: '32px',
      [basisPage.close]: { default: '28px 24px', [breakpoints.phone]: layout.pageGutter },
    },
    fontSize: { default: 14.5, [breakpoints.phone]: 15 },
    lineHeight: '24px',
    fontWeight: 600,
    color: { default: tokens.foreground, [breakpoints.phone]: tokens.mutedForeground },
  },
  headingSays: {
    display: {
      default: 'inline',
      [basisPage.close]: { default: 'block', [breakpoints.phone]: 'inline' },
    },
    marginInlineStart: {
      default: 10,
      [basisPage.close]: { default: 0, [breakpoints.phone]: 9 },
    },
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  points: { position: 'relative', margin: 0, marginBlockStart: 6, padding: 0, listStyle: 'none' },
  slot: { position: 'relative' },
  carried: { zIndex: 5 },
  point: {
    position: 'relative',
    display: 'flex',
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'flex-start',
    paddingInline: {
      default: '32px 24px',
      [basisPage.close]: {
        default: '28px 16px',
        [breakpoints.phone]: layout.pageGutter,
      },
    },
    borderBlockEndWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.foreground} 2.2%, transparent)`,
      ':focus-within': tokens.surface,
    },
    boxShadow: {
      default: 'none',
      ':focus-within': {
        default: `0 -1px 0 ${tokens.divider}, 0 1px 0 ${tokens.divider}`,
        [breakpoints.phone]: 'none',
      },
    },
    transitionProperty: 'background-color',
    transitionDuration: '150ms',
  },
  held: {
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.border}, 0 18px 36px -12px rgb(0 0 0 / 0.3)`,
  },
  grip: {
    position: 'absolute',
    insetInlineStart: { default: 10, [basisPage.close]: 7 },
    insetBlockStart: 0,
    display: 'grid',
    width: 14,
    height: 42,
    placeItems: 'center',
    color: `color-mix(in oklab, ${tokens.foreground} 26%, transparent)`,
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      '@media (hover: none)': 1,
    },
    cursor: 'grab',
    touchAction: 'none',
  },
  // in the hand it is taken by a grip as wide as a thumb, and only while the
  // order is what is being changed
  sortGrip: {
    position: 'static',
    order: 3,
    width: 44,
    height: 50,
    marginInlineEnd: -12,
    color: tokens.mutedForeground,
    opacity: 1,
  },
  gripSign: { width: 14, height: 14 },
  sortSign: { width: 20, height: 20 },
  number: {
    width: { default: 28, [basisPage.close]: { default: 24, [breakpoints.phone]: 26 } },
    flexShrink: 0,
    paddingBlock: { default: 9, [breakpoints.phone]: 12 },
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: { default: '24px', [breakpoints.phone]: '26px' },
    fontWeight: 500,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  seat: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  text: {
    paddingBlock: { default: 9, [breakpoints.phone]: 12 },
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '24px', [breakpoints.phone]: '26px' },
    color: tokens.foreground,
  },
  // in the hand they stand under the one that is being written, and only there
  does: {
    display: {
      default: 'flex',
      [breakpoints.phone]: {
        default: 'none',
        [stylex.when.ancestor(':focus-within')]: 'flex',
      },
    },
    flexShrink: 0,
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
    justifyContent: 'flex-end',
    marginBlock: { default: '7px 0', [breakpoints.phone]: '-6px 6px' },
    marginInline: { default: '8px -8px', [breakpoints.phone]: '0 -8px' },
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      [stylex.when.ancestor(':focus-within')]: 1,
      '@media (hover: none)': 1,
    },
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
  },
  adds: {
    display: 'flex',
    width: { default: 'auto', [breakpoints.phone]: '100%' },
    height: { default: 40, [breakpoints.phone]: 54 },
    alignItems: 'center',
    gap: { default: 13, [basisPage.close]: 9 },
    marginInlineStart: {
      default: 22,
      [basisPage.close]: { default: 18, [breakpoints.phone]: 0 },
    },
    paddingInline: { default: '10px 12px', [breakpoints.phone]: layout.pageGutter },
    borderWidth: 0,
    borderRadius: { default: 9, [breakpoints.phone]: 0 },
    fontFamily: 'inherit',
    fontSize: { default: 13.5, [breakpoints.phone]: 16 },
    fontWeight: { default: 500, [breakpoints.phone]: 600 },
    color: {
      default: tokens.surfaceMutedForeground,
      [breakpoints.phone]: { default: tokens.foreground, ':disabled': tokens.mutedForeground },
      ':hover:not(:disabled)': tokens.foreground,
      ':disabled': tokens.mutedForeground,
    },
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  round: { marginBlockStart: 22, paddingBlockStart: 24, borderBlockStart: EDGE },
  roundSays: {
    display: 'block',
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  link: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 3,
    marginInline: 2,
    color: tokens.foreground,
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
      ':hover': 'currentColor',
    },
    textUnderlineOffset: 4,
  },
  shared: {
    margin: 0,
    marginBlockStart: 6,
    paddingBlock: 0,
    paddingInline: {
      default: 32,
      [basisPage.close]: { default: '28px 24px', [breakpoints.phone]: layout.pageGutter },
    },
    listStyle: 'none',
  },
  one: {
    position: 'relative',
    paddingBlock: 7,
    paddingInlineStart: {
      default: 28,
      [basisPage.close]: { default: 24, [breakpoints.phone]: 26 },
    },
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: { default: '24px', [breakpoints.phone]: '26px' },
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    '::before': {
      content: '""',
      position: 'absolute',
      insetInlineStart: 3,
      insetBlockStart: 17,
      width: 4,
      height: 4,
      borderRadius: '50%',
      backgroundColor: `color-mix(in oklab, ${tokens.foreground} 32%, transparent)`,
    },
  },
  waits: { paddingInline: 32, paddingBlockStart: 24 },
})

const KINDS = [
  {
    kind: 'condition',
    name: m.point_condition,
    says: m.note_conditionSays,
    hint: m.note_conditionHint,
  },
  { kind: 'method', name: m.point_method, says: m.note_methodSays, hint: m.note_methodHint },
] as const satisfies readonly {
  readonly kind: PointKind
  readonly name: unknown
  readonly says: unknown
  readonly hint: unknown
}[]

const other = (kind: PointKind): PointKind => (kind === 'condition' ? 'method' : 'condition')
const nameOf = (kind: PointKind): string => KINDS.find((one) => one.kind === kind)!.name()

export function Notes({
  context,
  desk: given,
  sortable = false,
}: {
  context: QuestionBasisContext
  desk: QuestionBasisDesk
  /** in the hand they are put in order by themselves, once somebody says so */
  sortable?: boolean
}) {
  const { batchId } = context
  const desk = useDesk(context, given)
  const failure = useLoadFailure()
  const assisted = useRoundCharters(batchId, !given.readOnly).data?.assisted === true
  const shared = listOf(usePointLists(batchId).data, null)?.points ?? []
  const [drafting, setDrafting] = useState(false)
  const [turn, setTurn] = useState(0)
  const [sorting, setSorting] = useState(false)
  const asked = useLingering(drafting ? true : null)
  const { value, readOnly, put } = desk
  const written = { item: context.item, content: given.question }
  const points = value?.points ?? []
  const writing = useWriting(points, (next) => put({ points: next }))
  if (value === undefined)
    return (
      <div {...stylex.props(styles.waits)}>
        {desk.error === null ? (
          <Words w={180} />
        ) : (
          <LoadFailure
            size="section"
            failure={failure.of(desk.error)}
            onRetry={desk.retry}
            retrying={desk.retrying}
          />
        )}
      </div>
    )
  return (
    <div data-testid="question-notes" {...stylex.props(styles.notes)}>
      <header {...stylex.props(styles.head)}>
        <h2 {...stylex.props(styles.title)}>
          {m.points_title()}
          {points.length > 0 && <span {...stylex.props(styles.count)}>{points.length}</span>}
        </h2>
        <span {...stylex.props(styles.keys)}>
          {!readOnly && assisted && !sorting && (
            <AiKey
              data-testid="notes-draft"
              xstyle={styles.drafts}
              onClick={() => {
                setTurn((count) => count + 1)
                setDrafting(true)
              }}
            >
              {m.points_draft()}
            </AiKey>
          )}
          {!readOnly && sortable && points.length > 1 && (
            <button
              type="button"
              onClick={() => setSorting((on) => !on)}
              {...stylex.props(styles.sorts)}
            >
              {sorting ? m.note_sorted() : m.note_sort()}
            </button>
          )}
        </span>
        <p {...stylex.props(styles.says)}>{m.note_says()}</p>
      </header>
      {KINDS.map(({ kind, name, says, hint }) => (
        <Points
          key={kind}
          kind={kind}
          name={name()}
          says={says()}
          hint={hint()}
          points={writing.shown.filter((point) => point.kind === kind)}
          full={points.length >= POINTS_MOST}
          readOnly={readOnly}
          sorting={sorting}
          grips={!sortable}
          writing={writing}
        />
      ))}
      {shared.length > 0 && (
        <section aria-label={m.note_round()} {...stylex.props(styles.round)}>
          <h3 {...stylex.props(styles.heading)}>
            {m.note_round()}
            <span {...stylex.props(styles.roundSays)}>
              {m.note_roundSays()}
              <PageLink
                page="assessment/batch-settings"
                params={{ batchId }}
                search={{ section: 'assessment-basis/points' }}
                target="_blank"
                unavailable={m.note_roundSettings()}
                className={stylex.props(styles.link).className}
              >
                {m.note_roundSettings()}
                <ExternalLinkIcon aria-hidden size={12} />
              </PageLink>
              {m.note_roundChange()}
            </span>
          </h3>
          <ul {...stylex.props(styles.shared)}>
            {shared.map(({ id, text }) => (
              <li key={id} {...stylex.props(styles.one)}>
                {text}
              </li>
            ))}
          </ul>
        </section>
      )}
      {asked !== null && (
        <Suspense fallback={null}>
          <DraftPoints
            key={turn}
            open={drafting}
            batchId={batchId}
            question={candidateOf(written)}
            rule={ruleOf(written)}
            clauseIds={value.clauses.map(({ id }) => id)}
            known={points.map(({ text }) => text)}
            room={POINTS_MOST - points.length}
            onTake={(taken) =>
              put({ points: [...points, ...taken.map((one) => ({ key: nextPoint(), ...one }))] })
            }
            onClose={() => setDrafting(false)}
          />
        </Suspense>
      )}
    </div>
  )
}

function Points({
  kind,
  name,
  says,
  hint,
  points,
  full,
  readOnly,
  sorting,
  grips,
  writing,
}: {
  kind: PointKind
  name: string
  says: string
  hint: string
  points: readonly HeldPoint[]
  full: boolean
  readOnly: boolean
  /** in the hand: their order is what is being changed */
  sorting: boolean
  /** each has its grip beside it all the time */
  grips: boolean
  writing: ReturnType<typeof useWriting>
}) {
  const list = useRef<HTMLOListElement>(null)
  const order = useOrder((key, to) => writing.move(key, to))
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>, point: HeldPoint, at: number) => {
    // a name still being composed is not finished by the same key
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') event.currentTarget.blur()
    else if (event.key === 'Enter') {
      event.preventDefault()
      if (point.text.trim() !== '' && !full) writing.begin(kind, point.key)
    } else if (event.key === 'Backspace' && point.text === '' && at > 0) {
      event.preventDefault()
      const before = list.current?.querySelectorAll('textarea')[at - 1]
      before?.focus()
      before?.setSelectionRange(before.value.length, before.value.length)
    }
  }
  if (readOnly && points.length === 0) return null
  return (
    <section aria-label={name} data-testid={`notes-${kind}`} {...stylex.props(styles.list)}>
      <h3 {...stylex.props(styles.heading)}>
        {name}
        <span {...stylex.props(styles.headingSays)}>{says}</span>
      </h3>
      <ol ref={list} {...stylex.props(styles.points)}>
        {points.map((point, at) => {
          const held = order.held === point.key
          return (
            <li
              key={point.key}
              ref={order.seat(point.key)}
              data-testid="note"
              {...stylex.props(styles.slot, held && styles.carried)}
            >
              <div {...stylex.props(stylex.defaultMarker(), styles.point, held && styles.held)}>
                {!readOnly && (grips || sorting) && points.length > 1 && (
                  <span
                    aria-hidden
                    onPointerDown={(event) => order.take(event, point.key)}
                    {...stylex.props(styles.grip, sorting && styles.sortGrip)}
                  >
                    {sorting ? (
                      <MenuIcon {...stylex.props(styles.sortSign)} />
                    ) : (
                      <GripVerticalIcon {...stylex.props(styles.gripSign)} />
                    )}
                  </span>
                )}
                <span aria-hidden {...stylex.props(styles.number)}>
                  {at + 1}
                </span>
                <span {...stylex.props(styles.seat)}>
                  <Written
                    single
                    value={point.text}
                    readOnly={readOnly || sorting}
                    maxLength={POINT_LENGTH_MOST}
                    placeholder={hint}
                    aria-label={m.note_at({ kind: name, number: at + 1 })}
                    autoFocus={point.key === writing.begun}
                    xstyle={styles.text}
                    onChange={(text) => writing.write(point.key, text)}
                    onKeyDown={(event) => onKey(event, point, at)}
                    onBlur={() => writing.leave(point.key)}
                  />
                </span>
                {!readOnly && !sorting && (
                  // whoever presses one of them is still writing: the line keeps the caret
                  <span
                    onMouseDown={(event) => event.preventDefault()}
                    {...stylex.props(styles.does)}
                  >
                    <IconKey
                      label={m.note_turn({ kind: nameOf(other(kind)).toLowerCase() })}
                      onClick={() => writing.turn(point.key)}
                    >
                      <ArrowDownUpIcon aria-hidden size={15} />
                    </IconKey>
                    <IconKey label={m.point_removeHint()} onClick={() => writing.remove(point.key)}>
                      <Trash2Icon aria-hidden size={15} />
                    </IconKey>
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      {!readOnly && !sorting && (
        <button
          type="button"
          data-testid={`note-add-${kind}`}
          disabled={full}
          onClick={() => writing.begin(kind, null)}
          {...stylex.props(styles.adds)}
        >
          <PlusIcon aria-hidden size={15} />
          {full ? m.note_most({ count: POINTS_MOST }) : m.note_add({ kind: name.toLowerCase() })}
        </button>
      )}
    </section>
  )
}
