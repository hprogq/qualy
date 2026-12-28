import * as stylex from '@stylexjs/stylex'
import { Markdown } from '@qualy/ui/markdown'
import { useWritten } from './use-written.ts'

const s = stylex.create({ text: { marginBlock: 12 } })

/** the reply the assistant is at, as far as it is written; its place is where it will stand */
export function Writing({ text }: { text: string }) {
  return (
    <div data-testid="assistant-writing" aria-live="off">
      <Markdown xstyle={s.text}>{useWritten(text)}</Markdown>
    </div>
  )
}
