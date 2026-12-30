import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Turning } from '@qualy/ui/sheaf'
import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import { Spinner } from '@qualy/ui/spinner'
import type { Said } from './use-answers.ts'
import * as m from '#messages'

// Yes and no, and neither of them made easier to press than the other: what
// is asked is the reader's own to decide, and nothing they are talked into.

const styles = stylex.create({
  keys: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 },
  key: { height: 46, fontSize: 15 },
  keysOfPage: { gap: { default: 12, [sheaf.hand]: 10 } },
  keyOfPage: {
    position: 'relative',
    height: { default: 'clamp(48px, calc(var(--sheaf-tall) * 0.06), 54px)', [sheaf.hand]: 54 },
    borderRadius: { default: 14, [sheaf.hand]: 15 },
    fontSize: { default: 16, [sheaf.hand]: 16.5 },
  },
  turning: { position: 'absolute', insetInlineEnd: 20 },
})

export function Keys({
  no,
  saying,
  held = false,
  page = false,
  onSay,
}: {
  /** what saying no is: to all of it, or to what has come to it */
  readonly no: Said
  /** what is being said just now */
  readonly saying: Said | undefined
  readonly held?: boolean
  /** at the foot of a page of its own, and not in a window over one */
  readonly page?: boolean
  readonly onSay: (said: Said) => void
}) {
  const key = (said: Said, word: string) => (
    <Button
      variant="outline"
      data-say={said}
      // one press is one answer; the key keeps its word while it is sent
      aria-disabled={held || saying !== undefined || undefined}
      onClick={() => {
        if (!held && saying === undefined) onSay(said)
      }}
      className={stylex.props(styles.key, page && styles.keyOfPage).className}
    >
      {!page && saying === said && <Spinner aria-hidden />}
      {word}
      {page && saying === said && <Turning xstyle={styles.turning} />}
    </Button>
  )
  return (
    <div {...stylex.props(styles.keys, page && styles.keysOfPage)}>
      {key(no, m.ask_decline())}
      {key('agreed', m.ask_agree())}
    </div>
  )
}
