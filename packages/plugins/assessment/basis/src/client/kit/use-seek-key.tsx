import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { FolioKey } from '@qualy/ui/folio'
import { Seek } from '@qualy/web-table/seek'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const styles = stylex.create({
  line: {
    flexShrink: 0,
    paddingBlock: 12,
    paddingInline: 16,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
})

/**
 * Looking for something in the hand: a sign in the first line of the page, and
 * the field under that once somebody wants it, for as long as there is
 * something in it.
 */
export const useSeekKey = ({
  label,
  sought,
  onSeek,
}: {
  readonly label: string
  readonly sought: string
  readonly onSeek: (words: string) => void
}): { readonly seekKey: ReactNode; readonly seekLine: ReactNode } => {
  const [asked, setAsked] = useState(false)
  const open = asked || sought !== ''
  return {
    seekKey: (
      <FolioKey
        icon={SearchIcon}
        label={label}
        aria-pressed={open}
        onClick={() => {
          setAsked(!open)
          if (open) onSeek('')
        }}
      />
    ),
    seekLine: open && (
      <div {...stylex.props(styles.line)}>
        <Seek whole autoFocus={asked} label={label} sought={sought} onSeek={onSeek} />
      </div>
    ),
  }
}
