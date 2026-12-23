import { useEffect, useRef, useState, type RefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { ArrowUpIcon, FunctionSquareIcon, PaperclipIcon, SquareIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import type { AssistantReference } from '@qualy/web-runtime'
import * as m from '#messages'
import type { SensitiveInput } from '../errors.ts'
import { Held, icon } from './controls.tsx'
import { drafts } from './dock-state.ts'
import { Chip, fileMark, sizeOf } from './Files.tsx'
import { Questions, type Quiz } from './Questions.tsx'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6, padding: 4, paddingBottom: 2 },
  composer: {
    flexShrink: 0,
    paddingInline: 16,
    paddingBottom: 12,
  },
  frame: {
    position: 'relative',
    zIndex: 1,
    borderRadius: 14,
    backgroundColor: t.input,
    boxShadow: {
      default: `inset 0 0 0 1px ${t.border}`,
      ':focus-within': `inset 0 0 0 1px ${t.foreground}`,
    },
    padding: 8,
  },
  input: {
    fontSize: 13,
    lineHeight: 1.6,
    width: '100%',
    display: 'block',
    fontFamily: 'inherit',
    fieldSizing: 'content',
    minHeight: 48,
    maxHeight: 150,
    padding: 6,
    resize: 'none',
    borderWidth: 0,
    outlineStyle: 'none',
    backgroundColor: 'transparent',
    color: t.foreground,
    flexShrink: 0,
  },
  caution: {
    margin: 0,
    marginTop: 8,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 1.4,
    color: t.mutedForeground,
  },
  stopped: {
    margin: 0,
    paddingBlock: 4,
    paddingInline: 6,
    listStyle: 'none',
    fontSize: 12,
    lineHeight: 1.6,
    color: t.warningForeground,
    overflowWrap: 'anywhere',
  },
  // What stands on top of the composer when the assistant needs the reader:
  // a sheet as wide as the composer, rounded above and joined to it below,
  // casting its shade upward over the conversation.
  tray: {
    borderRadius: 16,
    backgroundColor: `color-mix(in oklch, ${t.hoverSurface} 60%, ${t.surface})`,
    boxShadow: `inset 0 0 0 1px ${t.border}, 0 -6px 20px -12px color-mix(in oklch, ${t.foreground} 30%, transparent)`,
  },
  trayBody: {
    maxHeight: 'min(320px, 42dvh)',
    overflowY: 'auto',
    paddingTop: 6,
    paddingInline: 8,
    paddingBottom: 10,
  },
})

const MAX_FILES = 5
type Found = SensitiveInput['found'][number]
export const unsendable = ({ kind, file, excerpt }: Found) =>
  m.unsendable({ kind, place: file === null ? 'message' : 'file', file: file ?? '', excerpt })

// What the reader is writing, taken up again when the panel is drawn anew
// under another shell of the same document.
export function useDraft() {
  const cache = useQueryClient()
  const written = drafts.get(cache)
  const [text, edit] = useState(written?.text ?? '')
  const [refs, refer] = useState<readonly AssistantReference[]>(written?.refs ?? [])
  const [files, attach] = useState<readonly File[]>(written?.files ?? [])
  useEffect(() => {
    drafts.set(cache, { text, refs, files })
  }, [cache, text, refs, files])
  // Files from the chooser, a paste or a drop, added to what is already
  // attached: up to five text files, the same file once.
  const take = (list: FileList) => {
    const fit = [...list].filter(
      (x) => x.size > 0 && x.size <= 131072 && /\.(txt|md|markdown)$/i.test(x.name),
    )
    if (fit.length < list.length) toast.error(m.invalidFile())
    const fresh = fit.filter(
      (x) =>
        !files.some(
          (y) => y.name === x.name && y.size === x.size && y.lastModified === x.lastModified,
        ),
    )
    const room = MAX_FILES - files.length
    if (fresh.length > room) toast.info(m.tooManyFiles({ count: MAX_FILES }))
    if (fresh.length && room > 0) attach([...files, ...fresh.slice(0, room)])
  }
  return { text, edit, refs, refer, files, attach, take }
}
export type Draft = ReturnType<typeof useDraft>

export function Composer({
  draft,
  quiz,
  asking,
  tray,
  begun,
  locked,
  valid,
  waitFor,
  stoppedFor,
  processing,
  input,
  onSkip,
  onStop,
  onSubmit,
}: {
  draft: Draft
  quiz: Quiz
  /** the input takes the answer to a question rather than a message */
  asking: boolean
  /** what rises from the top of the composer, by a name of its own */
  tray: string | null
  /** there is a conversation already */
  begun: boolean
  locked: boolean
  valid: boolean
  /** why the send key waits, said when the pointer rests on it */
  waitFor: string | null
  stoppedFor: readonly Found[]
  processing: boolean
  input: RefObject<HTMLTextAreaElement | null>
  onSkip: () => void
  /** none while there is nothing to stop yet, or it is being stopped */
  onStop: (() => void) | undefined
  onSubmit: () => void
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const { text, edit, refs, refer, files, attach, take } = draft
  const { question, selected, note, position, last, move, canAdvance } = quiz
  return (
    <div
      {...stylex.props(s.composer)}
      onDragOver={(e) => {
        if (!asking && e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={(e) => {
        if (asking || !e.dataTransfer.files.length) return
        e.preventDefault()
        take(e.dataTransfer.files)
      }}
    >
      <div {...stylex.props(!!tray && s.tray)}>
        {tray && (
          <div key={tray} data-testid="assistant-tray" {...stylex.props(s.trayBody)}>
            <Questions quiz={quiz} locked={locked} onSkip={onSkip} input={input} />
          </div>
        )}
        <div {...stylex.props(s.frame)}>
          {!asking && (refs.length > 0 || files.length > 0) && (
            <div {...stylex.props(s.chips)}>
              {refs.map((x) => (
                <Chip
                  key={x.id}
                  name={x.name}
                  mark={FunctionSquareIcon}
                  onRemove={() => refer(refs.filter((y) => y !== x))}
                />
              ))}
              {files.map((f) => (
                <Chip
                  key={`${f.name}:${String(f.size)}:${String(f.lastModified)}`}
                  name={f.name}
                  detail={sizeOf(f.size)}
                  mark={fileMark(f.name)}
                  onRemove={() => attach(files.filter((y) => y !== f))}
                />
              ))}
            </div>
          )}
          {stoppedFor.length > 0 && (
            <ul role="alert" {...stylex.props(s.stopped)} data-testid="assistant-stopped">
              {stoppedFor.map((x) => (
                <li key={JSON.stringify(x)}>{unsendable(x)}</li>
              ))}
            </ul>
          )}
          <textarea
            data-testid="assistant-input"
            ref={input}
            {...stylex.props(s.input)}
            rows={2}
            aria-label={asking && question ? question.question : m.prompt()}
            placeholder={asking ? m.answerNote() : begun ? m.reply() : m.prompt()}
            maxLength={asking ? 4000 : 65536}
            value={asking ? (selected?.note ?? '') : text}
            onChange={(e) => (asking ? note(e.currentTarget.value) : edit(e.currentTarget.value))}
            onPaste={(e) => {
              if (asking || !e.clipboardData.files.length) return
              e.preventDefault()
              take(e.clipboardData.files)
            }}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault()
                if (asking && !valid && canAdvance && !last) move(position + 1)
                else onSubmit()
              }
            }}
          />
          <div {...stylex.props(shared.row)}>
            <input
              ref={fileInput}
              type="file"
              accept="text/plain,.txt,.md"
              multiple
              {...stylex.props(shared.file)}
              onChange={(e) => {
                const files = e.target.files
                if (files) take(files)
                e.target.value = ''
              }}
            />
            {!asking &&
              icon(
                m.upload(),
                <PaperclipIcon size={16} />,
                () => fileInput.current?.click(),
                false,
              )}
            <span {...stylex.props(shared.grow)} />
            {processing && (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={m.stop()}
                title={m.stop()}
                disabled={!onStop}
                onClick={onStop}
              >
                <SquareIcon size={11} fill="currentColor" />
              </Button>
            )}
            <Held hint={waitFor}>
              <Button
                size="icon-sm"
                aria-label={asking ? m.answers() : m.send()}
                data-testid="assistant-send"
                disabled={locked || !valid}
                onClick={onSubmit}
              >
                <ArrowUpIcon />
              </Button>
            </Held>
          </div>
        </div>
      </div>
      <p {...stylex.props(s.caution)}>{m.caution()}</p>
    </div>
  )
}
