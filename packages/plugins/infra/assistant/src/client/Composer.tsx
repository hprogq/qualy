import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowUpIcon, PaperclipIcon, PlusIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { NamedIcon } from '@qualy/ui/named-icon'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { Written } from '@qualy/ui/written'
import * as m from '#messages'
import { fileMark, sizeOf } from './file-mark.tsx'
import { ACCEPTED, whyOf } from './files.ts'
import { Questions } from './Questions.tsx'
import { Tag, TagIcon } from './Said.tsx'
import { panel } from './panel.stylex.ts'
import { shared } from './shared.styles.ts'
import { useTalk } from './talk.ts'

const rising = stylex.keyframes({ from: { opacity: 0, transform: 'translateY(7px)' } })
const turning = stylex.keyframes({ to: { transform: 'rotate(1turn)' } })
const SHADE = '0 6px 22px -14px rgb(0 0 0 / 0.3)'
const HAIR = `inset 0 0 0 1px ${t.border}`
// The keys stand in the corners of the box and are round as it is: as far from
// one side as from the other, so its corner runs round them at one distance.
// What is read keeps twice that from the edge, and the drawing of the plus
// stands under the words.
const IN = 8
/** somebody writes in it: a key of it that holds the focus is not that */
const WRITING = ':has(textarea:focus)'
const KEY = { default: 32, [breakpoints.phone]: 36 }
const ROUND = { default: 24, [breakpoints.phone]: 26 }
const s = stylex.create({
  say: {
    flexShrink: 0,
    paddingBlock: {
      default: '6px 12px',
      [breakpoints.phone]: '6px max(10px, env(safe-area-inset-bottom))',
    },
    paddingInline: { default: 14, [breakpoints.phone]: 10 },
  },
  // what the reader is asked stands on what they write in, as one sheet with it
  tray: {
    borderRadius: ROUND,
    backgroundColor: t.surfaceInset,
    boxShadow: HAIR,
    animationName: { default: rising, [panel.still]: 'none' },
    animationDuration: '260ms',
    animationTimingFunction: panel.go,
  },
  asked: {
    maxHeight: 'min(340px, 44dvh)',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'none',
  },
  box: {
    position: 'relative',
    padding: IN,
    borderRadius: ROUND,
    backgroundColor: t.surface,
    boxShadow: {
      default: `${HAIR}, ${SHADE}`,
      [WRITING]: `inset 0 0 0 1px color-mix(in oklab, ${t.foreground} 34%, transparent), ${SHADE}`,
    },
    transitionProperty: 'box-shadow',
    transitionDuration: '150ms',
  },
  boxOn: { boxShadow: { default: HAIR, [WRITING]: HAIR } },
  over: {
    boxShadow: 'none',
    outlineWidth: 1.5,
    outlineStyle: 'dashed',
    outlineColor: `color-mix(in oklab, ${t.foreground} 46%, transparent)`,
    outlineOffset: -1.5,
  },
  // as far into the corner from above as from the side
  with: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 6,
    paddingBlock: '4px 3px',
    paddingInline: 4,
  },
  ring: { flexShrink: 0 },
  ringOn: {
    animationName: turning,
    animationDuration: '900ms',
    animationTimingFunction: 'linear',
    animationIterationCount: 'infinite',
  },
  why: { flexBasis: '100%', margin: 0, paddingInline: 6, fontSize: 12.5, lineHeight: '19px' },
  whyLine: { display: 'block' },
  // it grows with what is in it, and scrolls once it is as tall as it may be
  words: {
    minHeight: 24,
    maxHeight: 148,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'none',
    marginBlock: '7px 10px',
    paddingInline: 8,
    cursor: 'text',
  },
  // what is typed is 16 in a hand: an iPhone makes the page larger for less
  field: {
    fontSize: { default: 15, [breakpoints.phone]: 16 },
    lineHeight: '24px',
    '::placeholder': { fontSize: 15 },
  },
  bar: { display: 'flex', alignItems: 'center', gap: 4 },
  plus: {
    position: 'relative',
    width: KEY,
    height: KEY,
    borderRadius: '50%',
    color: t.foreground,
    backgroundColor: {
      default: 'transparent',
      ':hover': t.hoverSurface,
      ':is([data-state=open])': t.hoverSurface,
    },
    // a finger has more of it than is drawn
    '::after': { content: '""', position: 'absolute', inset: -IN },
  },
  skip: {
    height: KEY,
    paddingInline: 10,
    borderRadius: 18,
    fontSize: 14,
    fontWeight: 400,
    color: { default: t.mutedForeground, ':hover': t.foreground },
  },
  round: {
    display: 'grid',
    width: KEY,
    height: KEY,
    flexShrink: 0,
    placeItems: 'center',
    margin: 0,
    padding: 0,
    borderWidth: 0,
    borderRadius: '50%',
    outline: 'none',
    cursor: 'pointer',
  },
  send: {
    color: t.primaryForeground,
    backgroundColor: t.primary,
    opacity: { default: 1, ':hover': 0.86 },
    boxShadow: {
      default: 'none',
      ':focus-visible': `0 0 0 2px ${t.surface}, 0 0 0 4px ${t.focusRing}`,
    },
  },
  sendOff: {
    color: t.mutedForeground,
    opacity: 1,
    backgroundColor: t.surfaceMuted,
    cursor: 'default',
  },
  stop: {
    color: t.foreground,
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
    boxShadow: { default: HAIR, ':focus-visible': `0 0 0 2px ${t.focusRing}` },
  },
  caution: {
    margin: 0,
    marginBlockStart: 8,
    fontSize: 12,
    lineHeight: '18px',
    textAlign: 'center',
    color: t.mutedForeground,
  },
})

/** what the reader writes, with all that goes along with it */
export function Composer() {
  const talk = useTalk()
  const { draft, quiz, asking, about, processing, locked, valid, input, submit } = talk
  const { text, edit, refs, refer, files, attach, take, materials, choose, wants } = draft
  const { question, selected, note, position, last, move, canAdvance } = quiz
  const chooser = useRef<HTMLInputElement>(null)
  const [over, hover] = useState(false)
  const carries =
    !asking && (!!about || refs.length > 0 || files.length > 0 || materials.length > 0)
  const box = (
    <div {...stylex.props(s.box, asking && s.boxOn, over && s.over)}>
      {carries && (
        <div {...stylex.props(s.with)}>
          {about && refs.length === 0 && (
            <Tag
              testId="assistant-about"
              icon={<TagIcon name={about.icon} />}
              name={about.name}
              removes={m.apart()}
              onRemove={talk.leaveOut}
            />
          )}
          {refs.map((x) => (
            <Tag
              key={`${x.type} ${x.id} ${x.position ?? ''}`}
              icon={<TagIcon name={talk.iconOf(x.type)} />}
              name={x.position ? m.placed({ name: x.name, position: x.position }) : x.name}
              removes={m.remove({ name: x.name })}
              onRemove={() => refer(refs.filter((y) => y !== x))}
            />
          ))}
          {materials.map((one) => (
            <Tag
              key={one.id}
              icon={
                <TagIcon
                  name={talk.materials.find(({ id }) => id === one.from)?.icon ?? 'file-text'}
                />
              }
              name={one.name}
              removes={m.remove({ name: one.name })}
              onRemove={() => choose(materials.filter((y) => y !== one))}
            />
          ))}
          {files.map((f) => (
            <Tag
              key={f.key}
              icon={f.state === 'coming' ? <Coming part={f.part} /> : fileMark(f.name, 14)}
              name={f.name}
              end={
                f.state === 'there'
                  ? f.pages != null && f.pages > 1
                    ? m.filePagesInAll({ count: f.pages })
                    : sizeOf(f.size)
                  : f.state === 'coming'
                    ? f.part < 1
                      ? m.fileComing()
                      : m.fileOpening()
                    : undefined
              }
              bad={f.state === 'failed'}
              removes={m.remove({ name: f.name })}
              onRemove={() => attach((all) => all.filter((y) => y.key !== f.key))}
            />
          ))}
          {files.some(({ state }) => state === 'failed') && (
            <p role="alert" data-testid="assistant-file-why" {...stylex.props(s.why, shared.due)}>
              {[...new Set(files.flatMap((f) => (f.state === 'failed' ? [whyOf(f.why)] : [])))].map(
                (why) => (
                  <span key={why} {...stylex.props(s.whyLine)}>
                    {why}
                  </span>
                ),
              )}
            </p>
          )}
        </div>
      )}
      <div {...stylex.props(s.words)} onClick={() => input.current?.focus()}>
        <Written
          data-testid="assistant-input"
          ref={input}
          xstyle={s.field}
          aria-label={asking && question ? question.question : m.prompt()}
          placeholder={
            over
              ? m.dropHere()
              : asking
                ? m.answerNote()
                : (wants ?? (talk.id ? m.reply() : m.prompt()))
          }
          enterKeyHint="send"
          maxLength={asking ? 4000 : 65536}
          value={asking ? (selected?.note ?? '') : text}
          onChange={(words) => (asking ? note(words) : edit(words))}
          onPaste={(e) => {
            if (asking || !e.clipboardData.files.length) return
            e.preventDefault()
            take(e.clipboardData.files)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey) return
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            e.preventDefault()
            if (asking && !valid && canAdvance && !last) move(position + 1)
            else submit()
          }}
        />
      </div>
      <div {...stylex.props(s.bar)}>
        {!asking && <Materials onFile={() => chooser.current?.click()} />}
        <input
          ref={chooser}
          type="file"
          accept={ACCEPTED}
          multiple
          tabIndex={-1}
          aria-hidden
          {...stylex.props(shared.file)}
          onChange={(e) => {
            if (e.target.files) take(e.target.files)
            e.target.value = ''
          }}
        />
        <span {...stylex.props(shared.grow)} />
        {asking && (
          <Button
            size="sm"
            variant="ghost"
            aria-label={m.skip()}
            title={m.skip()}
            disabled={locked}
            {...stylex.props(s.skip)}
            onClick={talk.skip}
          >
            {m.skipShort()}
          </Button>
        )}
        {processing ? (
          <button
            type="button"
            aria-label={m.stop()}
            title={m.stop()}
            data-testid="assistant-stop"
            disabled={!talk.stop}
            {...stylex.props(s.round, s.stop)}
            onClick={talk.stop}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
              <rect width="12" height="12" rx="2.5" fill="currentColor" />
            </svg>
          </button>
        ) : (
          <button
            type="button"
            aria-label={asking ? m.answers() : m.send()}
            title={asking ? m.answers() : m.send()}
            data-testid="assistant-send"
            disabled={locked || !valid}
            {...stylex.props(s.round, s.send, (locked || !valid) && s.sendOff)}
            onClick={submit}
          >
            <ArrowUpIcon size={18} aria-hidden />
          </button>
        )}
      </div>
    </div>
  )
  return (
    <div
      {...stylex.props(s.say)}
      // A press beside the words leaves them the focus. Were the keyboard of a
      // phone to go first, the key would move from under the finger.
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) e.preventDefault()
      }}
      onDragOver={(e) => {
        if (asking || !e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        hover(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hover(false)
      }}
      onDrop={(e) => {
        hover(false)
        if (asking || !e.dataTransfer.files.length) return
        e.preventDefault()
        take(e.dataTransfer.files)
      }}
    >
      {asking && question ? (
        <div data-testid="assistant-tray" {...stylex.props(s.tray)}>
          <div {...stylex.props(s.asked)}>
            <Questions />
          </div>
          {box}
        </div>
      ) : (
        box
      )}
      <p {...stylex.props(s.caution)}>{m.caution()}</p>
    </div>
  )
}

const ROUND_LENGTH = 2 * Math.PI * 5
/** how much of a file is there, and that it is being opened once all of it is */
function Coming({ part }: { part: number }) {
  const opening = part >= 1
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden
      {...stylex.props(s.ring, opening && s.ringOn)}
    >
      <circle
        cx="7"
        cy="7"
        r="5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        opacity="0.25"
      />
      <circle
        cx="7"
        cy="7"
        r="5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeDasharray={`${String(ROUND_LENGTH * (opening ? 0.3 : Math.max(0.04, part)))} ${String(ROUND_LENGTH)}`}
        transform="rotate(-90 7 7)"
      />
    </svg>
  )
}

/** what can go along with a message, besides the page it is written on */
function Materials({ onFile }: { onFile: () => void }) {
  const { materials, choose } = useTalk()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          title={m.material()}
          aria-label={m.material()}
          {...stylex.props(s.plus)}
        >
          <PlusIcon size={20} strokeWidth={1.8} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={onFile}>
          <PaperclipIcon />
          {m.upload()}
        </DropdownMenuItem>
        {materials.map(({ id, icon, label }) => (
          <DropdownMenuItem key={id} onSelect={() => choose(id)}>
            <NamedIcon name={icon} />
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
