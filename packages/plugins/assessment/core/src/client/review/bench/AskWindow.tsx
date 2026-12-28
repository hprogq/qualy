import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FileIcon, TypeIcon, XIcon } from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ResponseRule, ResponseWithin } from '../../../review/terms.ts'
import { DeadlineChoice } from '../../deadline/DeadlineChoice.tsx'
import { deadlineSet, useDeadline, withinSent } from '../../deadline/use-deadline.ts'
import { DraftNote } from '../DraftNote.tsx'
import type { ReviewDto } from '../dto.ts'
import { type DraftReceipt, stageDraftId, useLocalDraft } from '../use-draft.ts'
import { DecisionWindow } from './DecisionWindow.tsx'
import { revisitOf } from './route.ts'
import type { Quote } from './hint-words.ts'
import type { WindowSpot } from './use-spot.ts'
import { Words } from './Words.tsx'
import * as m from '#messages'

// Asking for more: what is wanted and why, the single files and answers it
// comes down to, and until when. What was filed stays as it is; anything more
// than a few files and words is a refusal with advice.

/** one file or answer asked for */
interface Want {
  readonly label: string
  readonly kind: 'text' | 'file'
  readonly required: boolean
}

/** an ask as the window hands it over, before anything is sent */
export interface WordedSupplement {
  readonly instructions: string
  readonly requirements: readonly Want[]
  /** how long whoever filed it has to answer; absent where the round sets no deadlines */
  readonly within?: ResponseWithin
}

/** the longest the endpoint takes: what is asked, and the name of each piece */
const INSTRUCTIONS_MAX = 2000
const LABEL_MAX = 100

const styles = stylex.create({
  title: { fontWeight: 500 },
  list: { marginBlockStart: 7, borderRadius: 10, boxShadow: `inset 0 0 0 1px ${tokens.border}` },
  row: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 10,
    paddingInlineStart: 12,
    paddingInlineEnd: 6,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    boxShadow: {
      default: 'none',
      ':has([data-want]:focus)': `inset 0 0 0 1.5px ${tokens.focusRing}`,
    },
  },
  kind: { width: 15, height: 15, flexShrink: 0, color: tokens.mutedForeground },
  input: {
    minWidth: 0,
    height: 36,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    padding: 0,
    borderWidth: 0,
    outline: 'none',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    color: tokens.foreground,
    backgroundColor: 'transparent',
    '::placeholder': { color: tokens.mutedForeground },
  },
  must: {
    display: 'inline-flex',
    minHeight: { default: 30, [breakpoints.phone]: 44 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    cursor: 'pointer',
  },
  adds: { display: 'flex', gap: 4, padding: 4 },
  add: {
    height: { default: 36, [breakpoints.phone]: 44 },
    paddingInline: 9,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
})

const FIRST: readonly Want[] = [{ label: '', kind: 'file', required: true }]

export function AskWindow({
  review,
  rule,
  held,
  about,
  quotes,
  spot,
  onClose,
  onConfirm,
}: {
  review: ReviewDto
  /** how the round gives time to answer; null where it sets no deadlines */
  rule: ResponseRule | null
  held: WordedSupplement | undefined
  about: string
  quotes: readonly Quote[]
  spot: WindowSpot
  onClose: () => void
  onConfirm: (worded: WordedSupplement, receipt?: Promise<DraftReceipt | null>) => void
}) {
  const [instructions, setInstructions] = useState(held?.instructions ?? '')
  const [wants, setWants] = useState<readonly Want[]>(
    held === undefined || held.requirements.length === 0 ? FIRST : held.requirements,
  )
  const deadline = useDeadline(rule, held?.within)
  const box = useRef<HTMLTextAreaElement | null>(null)
  const list = useRef<HTMLDivElement | null>(null)
  const draft = useLocalDraft<{ instructions: string; pieces: readonly Want[] }>({
    id: stageDraftId(review.id, 'supplement', review.chain),
    value: { instructions, pieces: wants },
    empty: (one) => one.instructions === '' && JSON.stringify(one.pieces) === JSON.stringify(FIRST),
    onRestore: (one) => {
      setInstructions(one.instructions)
      setWants(one.pieces)
    },
  })
  const named = () => [...(list.current?.querySelectorAll<HTMLInputElement>('[data-want]') ?? [])]
  const edit = (index: number, next: Partial<Want>) =>
    setWants((current) => current.map((want, at) => (at === index ? { ...want, ...next } : want)))
  const add = (kind: Want['kind']) => {
    setWants((current) => [...current, { label: '', kind, required: kind === 'file' }])
    // the next thing to do is to name it
    requestAnimationFrame(() => named().at(-1)?.focus())
  }
  return (
    <DecisionWindow
      act="supplement"
      title={m.bench_ask()}
      about={about}
      confirm={m.supplement_send()}
      ready={
        deadlineSet(deadline) &&
        instructions.trim() !== '' &&
        wants.length > 0 &&
        wants.every((want) => want.label.trim() !== '')
      }
      spot={spot}
      first={() => box.current}
      owed={() =>
        instructions.trim() === '' ? box.current : named().find((one) => one.value.trim() === '')
      }
      onClose={onClose}
      onConfirm={() =>
        onConfirm(
          {
            instructions: instructions.trim(),
            requirements: wants.map((want) => ({ ...want, label: want.label.trim() })),
            ...withinSent(deadline),
          },
          draft.snapshot(),
        )
      }
    >
      <DraftNote
        draft={draft}
        onDiscard={() => {
          setInstructions('')
          setWants(FIRST)
        }}
      />
      <Words
        required
        label={m.bench_askWhat()}
        hint={m.bench_askHint()}
        seenBy={m.bench_seenByParticipant()}
        most={INSTRUCTIONS_MAX}
        quotes={quotes}
        boxRef={box}
        value={instructions}
        onChange={setInstructions}
      />
      <div>
        <div {...stylex.props(styles.title)}>{m.bench_askList()}</div>
        <div ref={list} {...stylex.props(styles.list)}>
          {wants.map((want, index) => {
            const Kind = want.kind === 'file' ? FileIcon : TypeIcon
            const kind = (want.kind === 'file' ? m.supplement_addFile : m.supplement_addText)()
            return (
              <div key={index} data-row {...stylex.props(styles.row)}>
                <Kind role="img" aria-label={kind} {...stylex.props(styles.kind)} />
                <input
                  {...noAutofill}
                  data-want=""
                  aria-label={m.supplement_pieceLabel()}
                  placeholder={(want.kind === 'file' ? m.bench_askFileName : m.bench_askTextName)()}
                  maxLength={LABEL_MAX}
                  value={want.label}
                  onChange={(event) => edit(index, { label: event.target.value })}
                  // on to the one after it, which begins as another of the same kind
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey) return
                    if (event.nativeEvent.isComposing || want.label.trim() === '') return
                    event.preventDefault()
                    const next = named()[index + 1]
                    if (next === undefined) add(want.kind)
                    else next.focus()
                  }}
                  {...stylex.props(styles.input)}
                />
                <label {...stylex.props(styles.must)}>
                  <Checkbox
                    checked={want.required}
                    onCheckedChange={(required) => edit(index, { required })}
                  />
                  {m.supplement_pieceRequired()}
                </label>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={m.bench_askDrop({ name: want.label || kind })}
                  disabled={wants.length === 1}
                  onClick={() => setWants((current) => current.filter((_, at) => at !== index))}
                >
                  <XIcon aria-hidden />
                </Button>
              </div>
            )
          })}
          <div {...stylex.props(styles.adds)}>
            <Button
              variant="ghost"
              onClick={() => add('file')}
              className={stylex.props(styles.add).className}
            >
              {m.bench_askFile()}
            </Button>
            <Button
              variant="ghost"
              onClick={() => add('text')}
              className={stylex.props(styles.add).className}
            >
              {m.bench_askText()}
            </Button>
          </div>
        </div>
      </div>
      {deadline !== null && (
        <DeadlineChoice
          deadline={deadline}
          overdue={(revisitOf(review) === null
            ? m.deadline_overdueAsk
            : m.deadline_overdueRevisit)()}
          noTime={m.deadline_noTimeToAsk({ min: deadline.rule.terms.min })}
        />
      )}
    </DecisionWindow>
  )
}
