import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { noAutofill } from '@qualy/ui/autofill'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const s = stylex.create({
  naming: {
    minWidth: 0,
    height: { default: 34, [breakpoints.phone]: 40 },
    flexGrow: 1,
    marginInlineEnd: 6,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 9,
    outlineStyle: 'none',
    boxShadow: `inset 0 0 0 1px ${t.foreground}`,
    color: t.foreground,
    font: 'inherit',
    fontSize: { default: 15, [breakpoints.phone]: 16 },
    fontWeight: 600,
    backgroundColor: 'transparent',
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
        if (e.key === 'Escape') {
          e.stopPropagation()
          finish(false)
        }
      }}
      {...stylex.props(s.naming)}
    />
  )
}
