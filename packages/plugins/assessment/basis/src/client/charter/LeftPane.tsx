import { type ReactNode, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Seek } from '@qualy/web-table/seek'
import type { Content, LeftOut } from '../api.ts'
import { Bar, Work } from './Bar.tsx'
import { groupsOf } from './left-groups.ts'
import * as m from '#messages'

// The lines of a file that are in none of its clauses, why, and the way back
// in for any of them.

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
  one: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) 84px 108px auto',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    alignItems: 'center',
    columnGap: 12,
    minHeight: 50,
    paddingBlock: 6,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '21px',
  },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  quiet: {
    display: { default: 'inline', [breakpoints.phone]: 'none' },
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  none: { margin: 0, paddingBlock: 28, paddingInline: 24, color: tokens.surfaceMutedForeground },
})

const WHY: Readonly<Record<LeftOut['why'], () => string>> = {
  furniture: m.left_furniture,
  contents: m.left_contents,
  title: m.left_title,
  removed: m.left_removed,
}

const pagesSaid = (pages: readonly number[]): string => {
  const [first, last] = [pages[0], pages.at(-1)]
  if (first === undefined || last === undefined) return ''
  return first === last ? m.page_name({ page: first }) : m.page_range({ from: first, to: last })
}

export function LeftPane({
  content,
  paged,
  busy,
  end,
  onTake,
  onPage,
}: {
  readonly content: Content
  readonly paged: boolean
  readonly busy: boolean
  readonly end: ReactNode
  /** takes one in; missing where the edition cannot be changed any more */
  readonly onTake?: ((at: number) => void) | undefined
  readonly onPage: (page: number) => void
}) {
  const [find, setFind] = useState('')
  const groups = useMemo(() => groupsOf(content.dropped), [content.dropped])
  const shown = groups.filter(({ text }) => find === '' || text.includes(find))
  return (
    <Work
      label={m.view_left()}
      bar={
        <Bar title={m.view_left()} note={m.left_many({ count: content.dropped.length })}>
          <Seek label={m.left_search()} sought={find} onSeek={setFind} />
          {end}
        </Bar>
      }
    >
      {shown.length === 0 ? (
        <p {...stylex.props(styles.none)}>{find === '' ? m.left_none() : m.left_noMatch()}</p>
      ) : (
        <ul {...stylex.props(styles.list)}>
          {shown.map(({ first, text, why, pages }) => (
            <li
              key={first}
              onClick={() => pages[0] !== undefined && onPage(pages[0])}
              {...stylex.props(styles.one)}
            >
              <span title={text} {...stylex.props(styles.cut)}>
                {text}
              </span>
              <span {...stylex.props(styles.quiet)}>{WHY[why]()}</span>
              <span {...stylex.props(styles.quiet)}>{paged && pagesSaid(pages)}</span>
              {onTake !== undefined && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={(event) => {
                    event.stopPropagation()
                    onTake(first)
                  }}
                >
                  {m.left_take()}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Work>
  )
}
