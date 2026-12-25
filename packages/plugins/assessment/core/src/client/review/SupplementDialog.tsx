import { useEffect, useState } from 'react'
import { FileIcon, PlusIcon, TypeIcon, XIcon } from 'lucide-react'
import * as stylex from '@stylexjs/stylex'
import { DraftNote } from './DraftNote.tsx'
import { stageDraftId, useLocalDraft, type DraftReceipt } from './use-draft.ts'

import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { Input } from '@qualy/ui/input'
import { Kbd, KbdGroup } from '@qualy/ui/kbd'
import { Label } from '@qualy/ui/label'
import { Textarea } from '@qualy/ui/textarea'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import type { ResponseRule, ResponseWithin } from '../../review/terms.ts'
import { DeadlineChoice } from '../deadline/DeadlineChoice.tsx'
import { deadlineSet, useDeadline, withinSent } from '../deadline/use-deadline.ts'
import { DecisionSheet } from './decide/DecisionSheet.tsx'
import { useFinePointer } from './pointer.ts'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'

// Asking for more backing without moving the round. The builder offers two
// shapes and only two - a written answer or files - so an ask can never grow
// into a second form the filing was not written under; anything richer than
// that is a rejection with a suggested version, which is the other door.
//
// The dialog composes the ask and hands it back; it does not send it. Asking
// is a disposition like approving, so it goes out through the same five
// second window - which is also the only way to take back a wording nobody
// should have been shown.

const styles = stylex.create({
  fixed: { flexShrink: 0 },
  toggle: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    lineHeight: '1rem',
    whiteSpace: 'nowrap',
  },
  // a border adds to the box and made this cap wider than its siblings; a
  // ring is paint
  capOnSurface: {
    backgroundColor: tokens.background,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  onSolid: {
    backgroundColor: 'color-mix(in oklab, currentColor 20%, transparent)',
    color: 'currentColor',
  },
  body: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  pieces: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  piecesTitle: {
    fontSize: 14,
    fontWeight: 500,
  },
  pieceRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  pieceKind: {
    display: 'flex',
    width: 96,
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  kindIcon: {
    width: 14,
    height: 14,
  },
  grow: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  addRow: {
    display: 'flex',
    gap: 8,
  },
  footer: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: 8,
  },
})

interface Piece {
  label: string
  kind: 'text' | 'file'
  required: boolean
}

/** an ask as the dialog hands it over, before anything is sent */
export interface WordedSupplement {
  readonly instructions: string
  readonly requirements: readonly Piece[]
  /** how long whoever filed has to answer; absent where the round sets no deadlines */
  readonly within?: ResponseWithin
}

/** the longest the request endpoint takes: the instructions, and each piece's name */
const INSTRUCTIONS_MAX = 2000
const LABEL_MAX = 100

export function SupplementDialog({
  open,
  instanceId,
  stage,
  rule,
  revisits,
  initial,
  onClose,
  onConfirm,
}: {
  /** false while it animates shut; it keeps drawing what it was showing */
  open: boolean
  /** the round the ask belongs to, which is what an unsent draft hangs on */
  instanceId: string
  stage: { route: string; stageId: string }
  /** how the round gives time to answer; null where it sets no deadlines */
  rule: ResponseRule | null
  /** the round reconsiders a decision already made, which stands if nothing comes back */
  revisits: boolean
  /** what the last attempt asked, when it came back unsent */
  initial?: WordedSupplement
  onClose: () => void
  onConfirm: (worded: WordedSupplement, receipt?: Promise<DraftReceipt | null>) => void
}) {
  const fine = useFinePointer()
  const [instructions, setInstructions] = useState(initial?.instructions ?? '')
  const [pieces, setPieces] = useState<readonly Piece[]>(() =>
    initial === undefined || initial.requirements.length === 0
      ? [{ label: '', kind: 'file', required: true }]
      : initial.requirements.map((piece) => ({ ...piece })),
  )

  const deadline = useDeadline(rule, initial?.within)

  const blankPieces: readonly Piece[] = [{ label: '', kind: 'file', required: true }]
  const draft = useLocalDraft<{ instructions: string; pieces: readonly Piece[] }>({
    id: stageDraftId(instanceId, 'supplement', stage),
    value: { instructions, pieces },
    empty: (one) =>
      one.instructions === '' &&
      one.pieces.length === 1 &&
      one.pieces[0]?.label === '' &&
      one.pieces[0]?.kind === 'file',
    onRestore: (one) => {
      setInstructions(one.instructions)
      setPieces(one.pieces)
    },
  })

  const edit = (index: number, next: Partial<Piece>) =>
    setPieces((current) =>
      current.map((piece, at) => (at === index ? { ...piece, ...next } : piece)),
    )
  const add = (kind: Piece['kind']) => {
    setPieces((current) => {
      // the new row's slot is where the cursor goes: asking for a piece and
      // then reaching for the mouse to name it defeats the shortcut
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLInputElement>(`[data-piece-slot="${current.length + 1}"]`)
          ?.focus(),
      )
      return [...current, { label: '', kind, required: true }]
    })
  }
  const remove = (index: number) => setPieces((current) => current.filter((_, at) => at !== index))

  // The same chords the send-back panel taught: ⌥ letters act while the
  // cursor is writing, ⌘↵ sends the finished ask. Read off the document so
  // a chord pressed inside the instructions box still lands.
  useEffect(() => {
    if (!fine || !open) return
    const down = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        if (ready) confirm()
        return
      }
      if (!event.altKey || event.metaKey || event.ctrlKey) return
      if (event.code === 'KeyF') {
        event.preventDefault()
        add('file')
        return
      }
      if (event.code === 'KeyT') {
        event.preventDefault()
        add('text')
        return
      }
      const digit = event.code.startsWith('Digit') ? Number(event.code.slice(5)) : NaN
      if (Number.isInteger(digit) && digit >= 1 && digit <= Math.min(9, pieces.length)) {
        event.preventDefault()
        document.querySelector<HTMLInputElement>(`[data-piece-slot="${digit}"]`)?.select()
      }
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  })

  const ready =
    deadlineSet(deadline) &&
    instructions.trim() !== '' &&
    pieces.length > 0 &&
    pieces.every((piece) => piece.label.trim() !== '')

  const confirm = () => {
    const receipt = draft.snapshot()
    onConfirm(
      {
        instructions: instructions.trim(),
        requirements: pieces.map((piece) => ({
          label: piece.label.trim(),
          kind: piece.kind,
          required: piece.required,
        })),
        ...withinSent(deadline),
      },
      receipt,
    )
  }

  const body = (
    <div {...stylex.props(styles.body)}>
      <DraftNote
        draft={draft}
        onDiscard={() => {
          setInstructions('')
          setPieces(blankPieces)
        }}
      />
      <Field label={m.supplement_instructionsLabel()} required>
        {(id) => (
          <Textarea
            id={id}
            rows={3}
            autoFocus={fine}
            maxLength={INSTRUCTIONS_MAX}
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
          />
        )}
      </Field>

      <div {...stylex.props(styles.pieces)}>
        <p {...stylex.props(styles.piecesTitle)}>{m.supplement_piecesLabel()}</p>
        {pieces.map((piece, index) => (
          <div key={index} {...stylex.props(styles.pieceRow)}>
            <span {...stylex.props(styles.pieceKind)}>
              {piece.kind === 'file' ? (
                <FileIcon aria-hidden className={stylex.props(styles.kindIcon).className} />
              ) : (
                <TypeIcon aria-hidden className={stylex.props(styles.kindIcon).className} />
              )}
              {(piece.kind === 'file' ? m.supplement_addFile : m.supplement_addText)()}
            </span>
            <Input
              value={piece.label}
              maxLength={LABEL_MAX}
              data-piece-slot={index + 1}
              placeholder={m.supplement_pieceLabel()}
              className={stylex.props(styles.grow).className}
              onChange={(event) => edit(index, { label: event.target.value })}
            />
            {fine && index < 9 && (
              <KbdGroup className={stylex.props(styles.fixed).className}>
                <Kbd>⌥</Kbd>
                <Kbd>{index + 1}</Kbd>
              </KbdGroup>
            )}
            <Label className={stylex.props(styles.toggle).className}>
              <Checkbox
                checked={piece.required}
                onCheckedChange={(checked) => edit(index, { required: checked === true })}
              />
              {m.supplement_pieceRequired()}
            </Label>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={pieces.length <= 1}
              onClick={() => remove(index)}
            >
              <XIcon aria-hidden />
              <VisuallyHidden>{m.supplement_pieceRemove()}</VisuallyHidden>
            </Button>
          </div>
        ))}
        <div {...stylex.props(styles.addRow)}>
          <Button variant="outline" size="sm" onClick={() => add('file')}>
            <PlusIcon aria-hidden />
            {m.supplement_addFile()}
            {fine && (
              // Ringed inside, not bordered: the outline button's own wash is
              // the same grey the chip defaults to, and the key vanished into
              // it - but a border adds to the box and made this ⌥ two pixels
              // wider than its siblings in the rows above. A ring is paint.
              <KbdGroup>
                <Kbd className={stylex.props(styles.capOnSurface).className}>⌥</Kbd>
                <Kbd className={stylex.props(styles.capOnSurface).className}>F</Kbd>
              </KbdGroup>
            )}
          </Button>
          <Button variant="outline" size="sm" onClick={() => add('text')}>
            <PlusIcon aria-hidden />
            {m.supplement_addText()}
            {fine && (
              <KbdGroup>
                <Kbd className={stylex.props(styles.capOnSurface).className}>⌥</Kbd>
                <Kbd className={stylex.props(styles.capOnSurface).className}>T</Kbd>
              </KbdGroup>
            )}
          </Button>
        </div>
      </div>

      {deadline !== null && (
        <DeadlineChoice
          deadline={deadline}
          overdue={(revisits ? m.deadline_overdueRevisit : m.deadline_overdueAsk)()}
          noTime={m.deadline_noTimeToAsk({ min: deadline.rule.terms.min })}
        />
      )}
    </div>
  )

  if (!fine) {
    return (
      <DecisionSheet
        open={open}
        title={m.supplement_dialogTitle()}
        hint={m.supplement_dialogHint()}
        slideLabel={m.review_slideSupplement()}
        waiting={m.review_sheetFillFirst()}
        ready={ready}
        onClose={onClose}
        onConfirm={confirm}
      >
        {body}
      </DecisionSheet>
    )
  }

  return (
    <FormDialog
      open={open}
      title={m.supplement_dialogTitle()}
      description={m.supplement_dialogHint()}
      onClose={onClose}
      footer={
        <div {...stylex.props(styles.footer)}>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button disabled={!ready} onClick={confirm}>
            {m.supplement_send()}
            <Kbd className={stylex.props(styles.onSolid).className}>⌘↵</Kbd>
          </Button>
        </div>
      }
    >
      {body}
    </FormDialog>
  )
}
