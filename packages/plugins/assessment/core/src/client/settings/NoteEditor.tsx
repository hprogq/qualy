import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { BoldIcon, LinkIcon, ListIcon, ListOrderedIcon } from 'lucide-react'
import { Field } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { type Block, type Inline, leadsOut, parseNote, writeNote } from '../batch/note-markdown.ts'
import { insertedHtml, noteHtml, readNoteDom } from './note-dom.ts'
import * as m from '#messages'

// The round's note, written the way it will be read.
//
// The element is the browser's own editor: typing, selecting, undoing and
// the keys for bold are what a reader already knows, on a phone as at a desk.
// What it can hold is what a note is made of (batch/note-markdown.ts) - bold,
// two kinds of list, links - and it is read back into that markup at every
// change, so nothing else ever leaves this field.
//
// React lays the words out once and then keeps its hands off them: from there
// on they are the browser's, and they are laid out anew only when the note
// becomes something the editor did not say itself - the change dropped, or
// somebody else's saved.

const styles = stylex.create({
  frame: {
    overflow: 'hidden',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: { default: tokens.border, ':focus-within': tokens.focusRing },
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surface,
  },
  held: { backgroundColor: tokens.surfaceInset },
  tools: {
    display: 'flex',
    gap: 2,
    paddingBlock: 4,
    paddingInline: 6,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    backgroundColor: tokens.surfaceInset,
  },
  tool: {
    width: { default: 34, [breakpoints.phone]: 44 },
    height: { default: 32, [breakpoints.phone]: 44 },
    backgroundColor: {
      default: 'transparent',
      ':hover': tokens.hoverSurface,
      '[aria-pressed="true"]': `color-mix(in oklab, ${tokens.foreground} 9%, transparent)`,
    },
  },
  glyph: { width: 16, height: 16 },
  box: {
    minHeight: 220,
    maxHeight: { default: 460, [breakpoints.phone]: 'none' },
    overflowY: 'auto',
    paddingBlock: 14,
    paddingInline: 16,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: 1.7,
    // what is typed is what stands there: two spaces are two
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    outline: 'none',
  },
  block: { marginBlockStart: 0, marginBlockEnd: 8 },
  list: {
    marginBlockStart: 0,
    marginBlockEnd: 8,
    paddingInlineStart: '1.5em',
    listStyleType: 'disc',
  },
  numbered: { listStyleType: 'decimal' },
  strong: { fontWeight: 600 },
  link: {
    color: tokens.foreground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 35%, transparent)`,
    textUnderlineOffset: 4,
  },
  linkFoot: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  linkRemove: { marginInlineEnd: 'auto' },
})

// The browser makes elements of its own as somebody writes, and each is
// dressed as it appears: the compiler gives styles to elements this code
// names, and these it does not.
const LOOK: Readonly<Record<string, string>> = {
  P: stylex.props(styles.block).className ?? '',
  DIV: stylex.props(styles.block).className ?? '',
  UL: stylex.props(styles.list).className ?? '',
  OL: stylex.props(styles.list, styles.numbered).className ?? '',
  LI: '',
  B: stylex.props(styles.strong).className ?? '',
  STRONG: stylex.props(styles.strong).className ?? '',
  A: stylex.props(styles.link).className ?? '',
}

const dress = (box: HTMLElement) => {
  for (const element of box.querySelectorAll<HTMLElement>('p, div, ul, ol, li, b, strong, a')) {
    const look = LOOK[element.tagName] ?? ''
    if (element.className !== look) element.className = look
  }
}

/** the words as they are first drawn, on a server as in a browser */
const drawn = (blocks: readonly Block[]): ReactNode => {
  const inline = (parts: readonly Inline[]): ReactNode =>
    parts.map((part, at) =>
      part.kind === 'text' ? (
        part.text
      ) : part.kind === 'strong' ? (
        <b key={at} className={LOOK['B']}>
          {inline(part.children)}
        </b>
      ) : (
        <a key={at} href={part.href} className={LOOK['A']}>
          {inline(part.children)}
        </a>
      ),
    )
  const lines = (all: readonly (readonly Inline[])[]): ReactNode =>
    all.flatMap((line, at) => [
      ...(at > 0 ? [<br key={`break-${at}`} />] : []),
      <span key={at}>{inline(line)}</span>,
    ])
  return blocks.map((block, at) =>
    block.kind === 'paragraph' ? (
      <p key={at} className={LOOK['P']}>
        {lines(block.lines)}
      </p>
    ) : (
      <ListOf key={at} block={block}>
        {block.items.map((item, index) => (
          <li key={index}>{lines(item)}</li>
        ))}
      </ListOf>
    ),
  )
}

function ListOf({
  block,
  children,
}: {
  block: Extract<Block, { kind: 'list' }>
  children: ReactNode
}) {
  return block.ordered ? (
    <ol start={block.start} className={LOOK['OL']}>
      {children}
    </ol>
  ) : (
    <ul className={LOOK['UL']}>{children}</ul>
  )
}

interface Standing {
  readonly bold: boolean
  readonly bullets: boolean
  readonly numbers: boolean
  readonly link: boolean
}
const NOWHERE: Standing = { bold: false, bullets: false, numbers: false, link: false }

/** the link the caret or the whole of a selection stands in */
const linkAt = (box: HTMLElement, range: Range | null): HTMLAnchorElement | null => {
  const from = range?.commonAncestorContainer
  const element = from instanceof Element ? from : from?.parentElement
  const link = element?.closest('a') ?? null
  return link !== null && box.contains(link) ? link : null
}

/** an address as somebody types one, made whole; null for what leads nowhere */
const addressFrom = (typed: string): string | null => {
  const said = typed.trim()
  if (said === '' || /\s/.test(said)) return null
  const whole = leadsOut(said)
  if (whole !== null) return whole
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(said)) return `mailto:${said}`
  return /^[^\s/:@.]+(?:\.[^\s/:@.]+)+(?::\d+)?(?:[/?#].*)?$/.test(said) ? `https://${said}` : null
}

export function NoteEditor({
  id,
  label,
  value,
  onChange,
  disabled = false,
  describedBy,
}: {
  id: string
  label: string
  value: string
  onChange: (next: string) => void
  disabled?: boolean
  describedBy?: string | undefined
}) {
  const box = useRef<HTMLDivElement>(null)
  /** what the box says, as it was last read out of it or laid out in it */
  const said = useRef(value)
  const [first] = useState(() => drawn(parseNote(value)))
  const [at, setAt] = useState<Standing>(NOWHERE)
  /** where the caret was, for a tool that takes the focus with it */
  const caret = useRef<Range | null>(null)
  const change = useRef(onChange)
  change.current = onChange

  useLayoutEffect(() => {
    const node = box.current
    if (node === null || said.current === value) return
    node.innerHTML = noteHtml(parseNote(value))
    dress(node)
    said.current = value
    caret.current = null
  }, [value])

  const read = () => {
    const node = box.current
    if (node === null) return
    dress(node)
    const next = writeNote(readNoteDom(node))
    said.current = next
    change.current(next)
  }

  useEffect(() => {
    const node = box.current
    if (node === null || disabled) return
    // paragraphs rather than bare divisions, which is what a note is made of
    document.execCommand('defaultParagraphSeparator', false, 'p')
    const look = () => {
      const selection = document.getSelection()
      const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
      if (range === null || !node.contains(range.commonAncestorContainer)) return
      caret.current = range.cloneRange()
      setAt({
        bold: document.queryCommandState('bold'),
        bullets: document.queryCommandState('insertUnorderedList'),
        numbers: document.queryCommandState('insertOrderedList'),
        link: linkAt(node, range) !== null,
      })
    }
    const hold = (event: InputEvent) => {
      // what a note has no markup for would be on the page and not in the note
      const kept = event.inputType === 'formatBold' || !event.inputType.startsWith('format')
      if (!kept || event.inputType === 'insertFromDrop') event.preventDefault()
    }
    document.addEventListener('selectionchange', look)
    node.addEventListener('beforeinput', hold)
    return () => {
      document.removeEventListener('selectionchange', look)
      node.removeEventListener('beforeinput', hold)
    }
  }, [disabled])

  /** back to where the reader was writing, whatever took the focus since */
  const resume = () => {
    const node = box.current
    if (node === null) return
    node.focus()
    const selection = document.getSelection()
    if (selection === null) return
    if (caret.current !== null) {
      selection.removeAllRanges()
      selection.addRange(caret.current)
    } else {
      selection.selectAllChildren(node)
      selection.collapseToEnd()
    }
  }
  const command = (name: string, argument?: string) => {
    resume()
    document.execCommand(name, false, argument)
    read()
  }

  /** a dash or a number and a space at the start of a line is how anybody begins a list */
  const beginList = () => {
    const selection = document.getSelection()
    const text = selection?.anchorNode
    if (selection === null || text == null || text.nodeType !== 3 || !selection.isCollapsed) return
    const typed = (text.nodeValue ?? '').slice(0, selection.anchorOffset).replaceAll('\u00a0', ' ')
    const list = /^[-*] $/.test(typed)
      ? 'insertUnorderedList'
      : /^1[.)] $/.test(typed)
        ? 'insertOrderedList'
        : null
    const block = text.parentElement?.closest('p, div, li')
    if (list === null || block == null || block.tagName === 'LI') return
    const before = document.createRange()
    before.setStart(block, 0)
    before.setEnd(text, 0)
    if (before.toString() !== '') return
    selection.setBaseAndExtent(text, 0, text, selection.anchorOffset)
    document.execCommand('delete')
    document.execCommand(list)
  }

  const tool = (
    name: string,
    icon: ReactNode,
    pressed: boolean,
    act: () => void,
    also: Partial<React.ComponentProps<'button'>> = {},
  ) => (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={name}
      title={name}
      aria-pressed={pressed}
      disabled={disabled}
      // the press must not take the selection it is about
      onMouseDown={(event) => event.preventDefault()}
      onClick={act}
      className={stylex.props(styles.tool).className}
      {...also}
    >
      {icon}
    </Button>
  )
  const glyph = stylex.props(styles.glyph).className

  return (
    <div {...stylex.props(styles.frame, disabled && styles.held)}>
      {!disabled && (
        <div role="toolbar" aria-label={m.settings_noteTools()} {...stylex.props(styles.tools)}>
          {tool(m.settings_noteBold(), <BoldIcon className={glyph} />, at.bold, () =>
            command('bold'),
          )}
          {tool(m.settings_noteBullets(), <ListIcon className={glyph} />, at.bullets, () =>
            command('insertUnorderedList'),
          )}
          {tool(m.settings_noteNumbers(), <ListOrderedIcon className={glyph} />, at.numbers, () =>
            command('insertOrderedList'),
          )}
          <LinkTool
            pressed={at.link}
            icon={<LinkIcon className={glyph} />}
            className={stylex.props(styles.tool).className}
            standing={() => {
              const link = box.current === null ? null : linkAt(box.current, caret.current)
              const words = caret.current?.toString() ?? ''
              return link !== null
                ? { href: link.getAttribute('href') ?? '', words: null }
                : { href: '', words: words === '' ? '' : null }
            }}
            onApply={(href, words) => {
              resume()
              const link = box.current === null ? null : linkAt(box.current, caret.current)
              if (link !== null) document.getSelection()?.selectAllChildren(link)
              if (words !== null) {
                const block: Block = {
                  kind: 'paragraph',
                  lines: [
                    [
                      {
                        kind: 'link',
                        href,
                        children: [{ kind: 'text', text: words === '' ? href : words }],
                      },
                    ],
                  ],
                }
                document.execCommand('insertHTML', false, insertedHtml([block]))
              } else document.execCommand('createLink', false, href)
              read()
            }}
            onRemove={() => {
              resume()
              const link = box.current === null ? null : linkAt(box.current, caret.current)
              if (link !== null) document.getSelection()?.selectAllChildren(link)
              document.execCommand('unlink')
              read()
            }}
          />
        </div>
      )}
      <div
        ref={box}
        id={id}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        aria-describedby={describedBy}
        aria-disabled={disabled || undefined}
        contentEditable={!disabled}
        suppressContentEditableWarning
        data-slot="note-editor"
        onInput={(event) => {
          if ((event.nativeEvent as InputEvent).data === ' ') beginList()
          read()
        }}
        onPaste={(event) => {
          event.preventDefault()
          const markup = event.clipboardData.getData('text/html')
          const pasted =
            markup === ''
              ? parseNote(event.clipboardData.getData('text/plain'))
              : readNoteDom(new DOMParser().parseFromString(markup, 'text/html').body)
          if (pasted.length === 0) return
          document.execCommand('insertHTML', false, insertedHtml(pasted))
          read()
        }}
        {...stylex.props(styles.box)}
      >
        {first}
      </div>
    </div>
  )
}

/** where a link leads, asked beside the key that makes one */
function LinkTool({
  pressed,
  icon,
  className,
  standing,
  onApply,
  onRemove,
}: {
  pressed: boolean
  icon: ReactNode
  className: string | undefined
  /** the link the caret is in, and whether there are words to make one of already */
  standing: () => { readonly href: string; readonly words: string | null }
  onApply: (href: string, words: string | null) => void
  onRemove: () => void
}) {
  const [open, setOpen] = useState(false)
  const [href, setHref] = useState('')
  const [words, setWords] = useState<string | null>(null)
  const [within, setWithin] = useState(false)
  const [wrong, setWrong] = useState(false)
  const apply = () => {
    const address = addressFrom(href)
    if (address === null) return setWrong(true)
    setOpen(false)
    onApply(address, words === null ? null : words.trim())
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          const now = standing()
          setHref(now.href)
          setWords(now.words)
          setWithin(now.href !== '')
          setWrong(false)
        }
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.settings_noteLink()}
          title={m.settings_noteLink()}
          aria-pressed={pressed}
          onMouseDown={(event) => event.preventDefault()}
          className={className}
        >
          {icon}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" width={320} aria-label={m.settings_noteLink()}>
        {words !== null && (
          <Field label={m.settings_linkWords()}>
            {(field, control) => (
              <Input
                id={field}
                {...control}
                value={words}
                autofill={false}
                onChange={(event) => setWords(event.target.value)}
              />
            )}
          </Field>
        )}
        <Field label={m.settings_linkAddress()} error={wrong ? m.settings_linkWrong() : undefined}>
          {(field, control) => (
            <Input
              id={field}
              {...control}
              value={href}
              autoFocus
              autofill={false}
              inputMode="url"
              placeholder="https://"
              onChange={(event) => {
                setHref(event.target.value)
                setWrong(false)
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                apply()
              }}
            />
          )}
        </Field>
        <div {...stylex.props(styles.linkFoot)}>
          {within && (
            <Button
              variant="ghost"
              size="sm"
              className={stylex.props(styles.linkRemove).className}
              onClick={() => {
                setOpen(false)
                onRemove()
              }}
            >
              {m.settings_linkRemove()}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
            {commonMessages.action_cancel()}
          </Button>
          <Button size="sm" onClick={apply}>
            {m.settings_linkApply()}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
