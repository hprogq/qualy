import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// That a question is only proposed, in the words of whoever proposes it and
// the ink of what a model wrote.

const styles = stylex.create({
  tag: {
    flexShrink: 0,
    paddingInline: 8,
    borderRadius: 6,
    fontSize: 12.5,
    lineHeight: '22px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.generatedFrom,
    backgroundColor: `color-mix(in oklab, ${tokens.generatedFrom} 9%, transparent)`,
  },
})

export function ProposedTag({ children }: { children: string }) {
  return <span {...stylex.props(styles.tag)}>{children}</span>
}
