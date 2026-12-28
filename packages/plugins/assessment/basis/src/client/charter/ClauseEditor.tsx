import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  FileMinusIcon,
  IndentDecreaseIcon,
  IndentIncreaseIcon,
  ListEndIcon,
  type LucideIcon,
  SplitIcon,
} from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Textarea } from '@qualy/ui/textarea'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Clause } from '../api.ts'
import type { ClauseAct } from './use-charter-acts.ts'
import * as m from '#messages'

// A clause taken in hand: what it is called, what it is about and what it
// says, and what may be wrong with how the file was cut.

const styles = stylex.create({
  edit: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: 10,
    marginBlock: 6,
    marginInline: 10,
    padding: 14,
    borderRadius: 12,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  named: {
    display: 'grid',
    gridTemplateColumns: {
      default: '116px minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    gap: 8,
  },
  tools: { display: 'flex', flexWrap: 'wrap', gap: 2, marginInline: -6 },
  tool: {
    display: 'inline-flex',
    height: { default: 30, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 6,
    paddingInline: 7,
    borderWidth: 0,
    borderRadius: 7,
    fontSize: 13,
    whiteSpace: 'nowrap',
    color: { default: tokens.surfaceMutedForeground, ':hover:not(:disabled)': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    opacity: { default: 1, ':disabled': 0.45 },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  glyph: { width: 14, height: 14 },
  body: { backgroundColor: tokens.surface, lineHeight: '24px' },
  keys: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  spring: { flexGrow: 1 },
})

function Tool({
  icon: Icon,
  word,
  disabled,
  onAct,
}: {
  readonly icon: LucideIcon
  readonly word: string
  readonly disabled: boolean
  readonly onAct: () => void
}) {
  return (
    <button type="button" disabled={disabled} onClick={onAct} {...stylex.props(styles.tool)}>
      <Icon aria-hidden {...stylex.props(styles.glyph)} />
      {word}
    </button>
  )
}

export function ClauseEditor({
  clause,
  first,
  busy,
  onAct,
  onClose,
}: {
  readonly clause: Clause
  /** there is no clause before it that could take it */
  readonly first: boolean
  readonly busy: boolean
  /** does it, and says whether it was done */
  readonly onAct: (act: ClauseAct) => Promise<boolean>
  readonly onClose: () => void
}) {
  const { id, kind, depth, readBody, readLabel } = clause
  const [label, setLabel] = useState(clause.label)
  const [topic, setTopic] = useState(clause.topic)
  const [body, setBody] = useState(clause.body)
  const text = useRef<HTMLTextAreaElement | null>(null)
  const [at, setAt] = useState(0)
  const section = kind === 'section'
  const changed = label !== clause.label || topic !== clause.topic || body !== clause.body
  const done = async (act: ClauseAct) => {
    if (await onAct(act)) onClose()
  }
  const write: ClauseAct = { kind: 'write', clauseId: id, as: kind, label, topic, body }
  /** what was typed goes with whatever is done to the clause next */
  const thenDo = async (act: ClauseAct) => {
    if (changed && !(await onAct(write))) return
    await done(act)
  }
  const splits = at > 0 && at < body.length
  return (
    <div data-testid="clause-editor" {...stylex.props(styles.edit)}>
      <div {...stylex.props(styles.named)}>
        <Input
          aria-label={m.clause_label()}
          placeholder={m.clause_labelPlaceholder()}
          value={label}
          maxLength={63}
          onChange={(event) => setLabel(event.target.value)}
        />
        <Input
          aria-label={section ? m.clause_heading() : m.clause_topic()}
          placeholder={section ? m.clause_heading() : m.clause_topicPlaceholder()}
          value={topic}
          maxLength={255}
          onChange={(event) => setTopic(event.target.value)}
        />
      </div>
      <div role="toolbar" aria-label={m.clause_tools()} {...stylex.props(styles.tools)}>
        {!section && (
          <>
            <Tool
              icon={SplitIcon}
              word={m.clause_split()}
              disabled={busy || !splits}
              onAct={() => void thenDo({ kind: 'split', clauseId: id, at })}
            />
            <Tool
              icon={ListEndIcon}
              word={m.clause_merge()}
              disabled={busy || first}
              onAct={() => void thenDo({ kind: 'merge', clauseId: id })}
            />
          </>
        )}
        <Tool
          icon={IndentDecreaseIcon}
          word={m.clause_outwards()}
          disabled={busy || depth === 0}
          onAct={() => void onAct({ kind: 'move', clauseId: id, by: -1 })}
        />
        <Tool
          icon={IndentIncreaseIcon}
          word={m.clause_inwards()}
          disabled={busy || first}
          onAct={() => void onAct({ kind: 'move', clauseId: id, by: 1 })}
        />
        <Tool
          icon={FileMinusIcon}
          word={m.clause_remove()}
          disabled={busy}
          onAct={() => void done({ kind: 'remove', clauseId: id })}
        />
      </div>
      {!section && (
        <Textarea
          ref={text}
          aria-label={m.clause_body()}
          value={body}
          maxLength={40_000}
          rows={Math.min(14, Math.max(3, body.split('\n').length + Math.ceil(body.length / 60)))}
          onChange={(event) => setBody(event.target.value)}
          onSelect={(event) => setAt(event.currentTarget.selectionStart)}
          className={stylex.props(styles.body).className}
        />
      )}
      <div {...stylex.props(styles.keys)}>
        {readBody !== null && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || (readBody === clause.body && readLabel === clause.label)}
            onClick={() => void done({ kind: 'restore', clauseId: id })}
          >
            {m.clause_restore()}
          </Button>
        )}
        <span {...stylex.props(styles.spring)} />
        <Button variant="outline" size="sm" onClick={onClose}>
          {m.common_cancel()}
        </Button>
        <Button
          size="sm"
          disabled={busy || !changed}
          onClick={() => void done(write)}
          data-testid="clause-save"
        >
          {m.common_save()}
        </Button>
      </div>
    </div>
  )
}
