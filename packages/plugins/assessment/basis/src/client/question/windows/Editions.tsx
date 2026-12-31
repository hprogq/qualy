import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { labelled } from '../../kit/edition-name.ts'
import { usePublished } from '../../words/use-published.ts'
import * as m from '#messages'

const styles = stylex.create({
  heads: {
    display: 'grid',
    flexShrink: 0,
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundColor: tokens.background,
  },
  head: {
    minWidth: 0,
    paddingBlock: { default: '16px 17px', [breakpoints.phone]: '13px 14px' },
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
    borderInlineStartWidth: { default: 1, ':first-child': 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
  },
  small: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  name: {
    display: 'block',
    marginBlockStart: 2,
    fontSize: 16,
    lineHeight: '25px',
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
})

interface Edition {
  readonly number: number
  readonly label: string | null
  readonly publishedAt: string | null
}

/** the two editions beside each other: what each is called, and when it was published */
export function Editions({ was, now }: { was: Edition; now: Edition }) {
  const published = usePublished()
  return (
    <div {...stylex.props(styles.heads)}>
      {[
        { says: m.move_from(), edition: was },
        { says: m.update_to(), edition: now },
      ].map(({ says, edition }) => (
        <div key={says} {...stylex.props(styles.head)}>
          <span {...stylex.props(styles.small)}>{says}</span>
          <span {...stylex.props(styles.name)}>{labelled(edition)}</span>
          {edition.publishedAt !== null && (
            <span {...stylex.props(styles.small)}>
              {m.later_published({ when: published(edition.publishedAt) })}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}
