import { type KeyboardEvent, useCallback, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FileQuestionIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { HandWaits } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { Written } from '@qualy/ui/written'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { type PointKind, POINT_LENGTH_MOST } from '../../../question/words.ts'
import { basisApi } from '../../api.ts'
import { clauseName } from '../../charter/clause-names.ts'
import { ClauseText } from '../../kit/ClauseText.tsx'
import { KINDS, kindWords } from '../../points/point-words.ts'
import { noModelWords } from '../../words/refusal-words.ts'
import { useOnce } from '../use-once.ts'
import { askedWords } from '../use-related.ts'
import type { candidateOf } from '../written.ts'
import * as m from '#messages'

// The points that follow from what a question goes by, as a model drafts
// them. Each is read against the words it follows from, and may be put
// otherwise, before any of them is added; what nothing the question goes by
// says is told beside them, for somebody to settle and no model.

type Drafted = ApiResult<typeof basisApi, 'assessmentBasis', 'proposeReviewPoints'>

interface Draft {
  readonly at: number
  readonly kind: PointKind
  readonly text: string
  readonly on: boolean
  readonly from: Drafted['points'][number]['from']
  /** it gives a number that is in nothing it was drafted from */
  readonly odd: boolean
}

const styles = stylex.create({
  list: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    padding: { default: '4px 12px 16px', [breakpoints.phone]: '4px 8px 20px' },
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  group: {
    margin: 0,
    padding: '14px 12px 6px',
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
  count: { marginInlineStart: 6, fontVariantNumeric: 'tabular-nums' },
  row: {
    display: 'flex',
    marginBlockStart: { default: 2, ':first-child': 0 },
    borderRadius: 10,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  rowOn: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 6%, transparent)` },
  tick: { flexShrink: 0, padding: '13px 2px 12px 12px' },
  press: {
    minWidth: 0,
    flexGrow: 1,
    padding: '10px 12px 10px 10px',
    borderWidth: 0,
    borderRadius: 10,
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  alone: { paddingInlineStart: 12 },
  short: {
    display: '-webkit-box',
    overflow: 'hidden',
    lineHeight: { default: '22px', [breakpoints.phone]: '25px' },
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
  },
  off: { color: tokens.mutedForeground },
  view: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingBlock: { default: '22px 30px', [breakpoints.phone]: '18px 28px' },
    paddingInline: { default: '28px 32px', [breakpoints.phone]: layout.pageGutter },
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  words: {
    paddingBlock: '4px 14px',
    fontSize: 18,
    lineHeight: '30px',
    fontWeight: 500,
  },
  seat: {
    marginBlockStart: 14,
    boxShadow: {
      default: `inset 0 -1px 0 ${tokens.border}`,
      ':hover': `inset 0 -1px 0 color-mix(in oklab, ${tokens.foreground} 40%, transparent)`,
      ':focus-within': `inset 0 -2px 0 ${tokens.foreground}`,
    },
  },
  odd: { margin: 0, marginBlockStart: 10, fontSize: 13.5, color: tokens.warningForeground },
  from: { marginBlockStart: 24 },
  fromTitle: {
    margin: 0,
    marginBlockEnd: 6,
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  source: { marginBlockStart: { default: 18, ':first-of-type': 0 } },
  charter: { display: 'block', marginInlineStart: -6, lineHeight: '24px', fontWeight: 600 },
  rule: { marginInlineStart: 0 },
  number: { display: 'block', marginBlockStart: 8, fontWeight: 500 },
  topic: { marginInlineStart: 10, fontWeight: 400, color: tokens.mutedForeground },
  body: {
    marginBlockStart: 4,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: '27px',
    color: tokens.surfaceMutedForeground,
    whiteSpace: 'pre-line',
  },
  about: { margin: 0, fontSize: 18, lineHeight: '30px', fontWeight: 500 },
  tell: { margin: 0, padding: '22px 28px 0', fontSize: 13.5, color: tokens.mutedForeground },
})

export function DraftPoints({
  open,
  batchId,
  question,
  rule,
  clauseIds,
  known,
  room,
  onTake,
  onClose,
}: {
  /** false while it goes away */
  open: boolean
  batchId: string
  /** the question as it stands on its page, or which one that is saved */
  question: ReturnType<typeof candidateOf> | { readonly itemId: string }
  /** the rule written on it; null where that is read beside this window */
  rule: string | null
  /** what it goes by, as that stands there */
  clauseIds: readonly string[]
  /** what it is judged by already */
  known: readonly string[]
  /** how many more it may have */
  room: number
  onTake: (points: readonly { readonly kind: PointKind; readonly text: string }[]) => void
  onClose: () => void
}) {
  const hand = useIsMobile()
  const { assessmentBasis } = useApi(basisApi)
  /** without a rule or a clause there is nothing for a point to follow from */
  const enough = rule !== '' || clauseIds.length > 0
  const [drafts, setDrafts] = useState<readonly Draft[] | null>(null)
  const [open_, setOpenQuestions] = useState<Drafted['questions']>([])
  const [refused, setRefused] = useState<string | null>(null)
  const [at, setAt] = useState<string>('0')
  /** in the hand one half stands there at a time, and the list comes first */
  const [into, setInto] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const { mutate } = useApiMutation({
    mutationFn: () =>
      assessmentBasis.proposeReviewPoints({
        params: { batchId },
        payload: {
          question,
          clauseIds,
          known: known.filter((text) => text.trim() !== ''),
        },
      }),
    onMutate: () => setRefused(null),
    onSuccess: ({ points, questions }) => {
      // one with a number none of the clauses has is not taken by itself
      const all = points.map((point, n): Draft => ({ ...point, at: n, on: !point.odd }))
      setDrafts(all)
      setOpenQuestions(questions)
      const first = KINDS.flatMap((kind) => all.filter((one) => one.kind === kind))[0]
      setAt(first === undefined ? 'open-0' : String(first.at))
    },
    onError: (error) => setRefused(askedWords(error)),
    // no answer came at all: that was said already, and it can be asked again
    onSettled: (_, error) => {
      if (error) setRefused((said) => said ?? noModelWords('failed'))
    },
  })
  const ask = useCallback(() => mutate(), [mutate])
  useOnce(enough, ask)
  const put = (n: number, next: Partial<Draft>) =>
    setDrafts((was) => was?.map((one) => (one.at === n ? { ...one, ...next } : one)) ?? null)
  const taken = (drafts ?? []).filter(({ on, text }) => on && text.trim() !== '')
  const draft = drafts?.find((one) => String(one.at) === at)
  const unsaid = open_[at.startsWith('open-') ? Number(at.slice(5)) : -1]
  const nothing = drafts !== null && drafts.length + open_.length === 0
  const listed = drafts !== null && !nothing
  const read = hand && into

  const order = [
    ...KINDS.flatMap((kind) => (drafts ?? []).filter((one) => one.kind === kind)).map((one) =>
      String(one.at),
    ),
    ...open_.map((_, n) => `open-${String(n)}`),
  ]
  const onKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    const next = by === 0 ? undefined : order[order.indexOf(at) + by]
    if (next === undefined) return
    event.preventDefault()
    setAt(next)
    list.current?.querySelector<HTMLElement>(`[data-draft="${next}"]`)?.focus()
  }
  const look = (key: string) => {
    setAt(key)
    setInto(true)
  }

  return (
    <WorkWindow
      open={open}
      testId="draft-points"
      width="57.5rem"
      title={m.draft_title()}
      {...(read ? { onBack: () => setInto(false) } : {})}
      onClose={onClose}
    >
      <WorkBody
        first={
          listed
            ? {
                name: m.points_title(),
                width: 336,
                away: read,
                body: (
                  <div ref={list} onKeyDown={onKeys} {...stylex.props(styles.list)}>
                    {KINDS.map((kind) => {
                      const own = drafts.filter((one) => one.kind === kind)
                      return (
                        own.length > 0 && (
                          <section key={kind} aria-label={kindWords(kind)}>
                            <h3 {...stylex.props(styles.group)}>
                              {kindWords(kind)}
                              <span {...stylex.props(styles.count)}>{own.length}</span>
                            </h3>
                            {own.map((one) => (
                              <div
                                key={one.at}
                                data-testid="draft-point"
                                {...stylex.props(
                                  styles.row,
                                  !hand && String(one.at) === at && styles.rowOn,
                                )}
                              >
                                <span {...stylex.props(styles.tick)}>
                                  <Checkbox
                                    aria-label={m.draft_take({ text: one.text })}
                                    checked={one.on}
                                    onCheckedChange={(on) => put(one.at, { on })}
                                  />
                                </span>
                                <button
                                  type="button"
                                  data-draft={one.at}
                                  aria-current={String(one.at) === at || undefined}
                                  onClick={() => look(String(one.at))}
                                  {...stylex.props(styles.press)}
                                >
                                  <span {...stylex.props(styles.short, !one.on && styles.off)}>
                                    {one.text.trim() === '' ? m.rows_unnamed() : one.text}
                                  </span>
                                </button>
                              </div>
                            ))}
                          </section>
                        )
                      )
                    })}
                    {open_.length > 0 && (
                      <section aria-label={m.draft_open()}>
                        <h3 {...stylex.props(styles.group)}>
                          {m.draft_open()}
                          <span {...stylex.props(styles.count)}>{open_.length}</span>
                        </h3>
                        {open_.map(({ about }, n) => {
                          const key = `open-${String(n)}`
                          return (
                            <div
                              key={key}
                              {...stylex.props(styles.row, !hand && key === at && styles.rowOn)}
                            >
                              <button
                                type="button"
                                data-draft={key}
                                aria-current={key === at || undefined}
                                onClick={() => look(key)}
                                {...stylex.props(styles.press, styles.alone)}
                              >
                                <span {...stylex.props(styles.short)}>{about}</span>
                              </button>
                            </div>
                          )
                        })}
                      </section>
                    )}
                  </div>
                ),
              }
            : null
        }
        second={{
          name: m.draft_from(),
          away: hand && listed && !read,
          body: !enough ? (
            <Nothing
              fills
              icon={FileQuestionIcon}
              title={m.draft_notYet()}
              says={m.draft_noneHint()}
            />
          ) : refused !== null ? (
            <Nothing fills icon={FileQuestionIcon} title={refused}>
              <Button variant="outline" onClick={ask}>
                {m.draft_again()}
              </Button>
            </Nothing>
          ) : drafts === null ? (
            <>
              <p role="status" {...stylex.props(styles.tell)}>
                {m.draft_asking()}
              </p>
              <HandWaits rows={5} end={false} />
            </>
          ) : nothing ? (
            <Nothing
              fills
              icon={FileQuestionIcon}
              title={m.draft_none()}
              says={m.draft_noneMore()}
            />
          ) : draft !== undefined ? (
            <div key={draft.at} {...stylex.props(styles.view)}>
              <ToggleGroup
                aria-label={m.point_kind()}
                size="line"
                shape="field"
                value={draft.kind}
                onValueChange={(next) => next !== '' && put(draft.at, { kind: next as PointKind })}
              >
                {KINDS.map((kind) => (
                  <ToggleGroupItem key={kind} value={kind}>
                    {kindWords(kind)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <div {...stylex.props(styles.seat)}>
                <Written
                  single
                  value={draft.text}
                  maxLength={POINT_LENGTH_MOST}
                  placeholder={m.draft_placeholder()}
                  aria-label={m.points_title()}
                  xstyle={styles.words}
                  onChange={(text) => put(draft.at, { text })}
                />
              </div>
              {draft.odd && <p {...stylex.props(styles.odd)}>{m.draft_odd()}</p>}
              <section {...stylex.props(styles.from)}>
                <h3 {...stylex.props(styles.fromTitle)}>{m.draft_from()}</h3>
                {draft.from.length === 0 ? (
                  <div>
                    <span {...stylex.props(styles.charter, styles.rule)}>{m.draft_fromRule()}</span>
                    {rule !== null && <div {...stylex.props(styles.body)}>{rule}</div>}
                  </div>
                ) : (
                  draft.from.map((clause) => (
                    <div key={clause.id} {...stylex.props(styles.source)}>
                      <span {...stylex.props(styles.charter)}>
                        {m.titled({ title: clause.charter })}
                      </span>
                      <span {...stylex.props(styles.number)}>
                        {clauseName(clause)}
                        <span {...stylex.props(styles.topic)}>{clause.topic}</span>
                      </span>
                      <div {...stylex.props(styles.body)}>
                        <ClauseText body={clause.body} />
                      </div>
                    </div>
                  ))
                )}
              </section>
            </div>
          ) : (
            unsaid !== undefined && (
              <div key={at} {...stylex.props(styles.view)}>
                <p {...stylex.props(styles.about)}>{unsaid.about}</p>
                {unsaid.why !== '' && (
                  <section {...stylex.props(styles.from)}>
                    <h3 {...stylex.props(styles.fromTitle)}>{m.draft_why()}</h3>
                    <div {...stylex.props(styles.body)}>{unsaid.why}</div>
                  </section>
                )}
              </div>
            )
          ),
        }}
        foot={{
          says: !listed
            ? null
            : taken.length > room
              ? m.draft_room({ count: room })
              : m.draft_check(),
          ready: false,
          key: taken.length > 0 ? m.draft_go({ count: taken.length }) : m.point_add(),
          disabled: taken.length === 0 || taken.length > room,
          onAct: () => {
            onTake(taken.map(({ kind, text }) => ({ kind, text: text.trim() })))
            onClose()
          },
        }}
        onClose={onClose}
      />
    </WorkWindow>
  )
}
