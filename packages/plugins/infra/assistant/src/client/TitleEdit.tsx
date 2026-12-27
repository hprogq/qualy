import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { noAutofill } from '@qualy/ui/autofill'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const s = stylex.create({
  titleEdit: {
    minWidth: 0,
    flexGrow: 1,
    height: 32,
    paddingInline: 8,
    marginLeft: -8,
    borderRadius: 8,
    borderWidth: 0,
    outlineStyle: 'none',
    boxShadow: `inset 0 0 0 1px ${t.foreground}`,
    backgroundColor: t.input,
    color: t.foreground,
    font: 'inherit',
    fontSize: 14,
    fontWeight: 600,
  },
})

// A conversation's title, edited where it stands: Enter or leaving keeps
// the words, Escape puts them back.
export function TitleEdit({ title, onDone }: { title: string; onDone: (title: string) => void }) {
  const [value, set] = useState(title)
  const done = useRef(false)
  const finish = (keep: boolean) => {
    if (done.current) return
    done.current = true
    onDone(keep ? value.trim() : '')
  }
  return (
    <input
      {...noAutofill}
      autoFocus
      aria-label={m.rename()}
      maxLength={100}
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => set(e.currentTarget.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) finish(true)
        if (e.key === 'Escape') finish(false)
      }}
      {...stylex.props(s.titleEdit)}
    />
  )
}
