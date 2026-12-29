import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const styles = stylex.create({
  fact: {
    marginInlineStart: { default: 11, ':first-child': 0 },
    paddingInlineStart: { default: 11, ':first-child': 0 },
    borderInlineStartWidth: { default: 1, ':first-child': 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    lineHeight: '14px',
  },
})

/** a few things that are said of something, one beside the other with a line between them */
export const Facts = ({ facts }: { readonly facts: readonly string[] }) =>
  facts.map((fact) => (
    <span key={fact} {...stylex.props(styles.fact)}>
      {fact}
    </span>
  ))
