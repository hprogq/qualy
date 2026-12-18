'use client'
import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CopyIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as messages from '@qualy/web-i18n/messages'

// The number a reader quotes to whoever looks after the system: the
// server's own id for the request that went wrong, which its log files the
// failure under. Pressed, the whole number is selected, ready to copy by
// hand; the button beside it copies it outright, and says so.

const styles = stylex.create({
  reference: {
    maxWidth: '100%',
    fontSize: 12,
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  code: { userSelect: 'all', cursor: 'text' },
  copy: {
    marginInlineStart: 4,
    padding: 4,
    borderWidth: 0,
    borderRadius: 4,
    verticalAlign: 'middle',
    color: 'inherit',
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 70%, transparent)`,
    },
    cursor: 'pointer',
  },
})

/** selects the whole of an element's text, so one press is enough to copy it */
const selectAll = (node: HTMLElement | null) => {
  if (node === null) return
  const range = document.createRange()
  range.selectNodeContents(node)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

export function ProblemReference({ id }: { id: string }) {
  const code = useRef<HTMLElement>(null)
  const [copied, setCopied] = useState<string>()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id)
      setCopied(id)
    } catch {
      // without the clipboard, the number selected is the next best thing
      selectAll(code.current)
    }
  }
  return (
    <div data-problem-reference="" {...stylex.props(styles.reference)}>
      {messages.load_problemId()}{' '}
      <code ref={code} onClick={() => selectAll(code.current)} {...stylex.props(styles.code)}>
        {id}
      </code>
      <button
        type="button"
        aria-label={messages.load_copyProblemId()}
        onClick={() => void copy()}
        {...stylex.props(styles.copy)}
      >
        <CopyIcon aria-hidden width={14} height={14} />
      </button>
      <span role="status">{copied === id ? messages.load_problemIdCopied() : ''}</span>
    </div>
  )
}
