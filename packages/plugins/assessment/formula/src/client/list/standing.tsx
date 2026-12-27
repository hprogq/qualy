import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ListedFormula } from '../../api.ts'
import * as m from '#messages'

const styles = stylex.create({
  tag: {
    display: 'inline-block',
    flexShrink: 0,
    paddingInline: 7,
    borderRadius: 6,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 12,
    lineHeight: '21px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  due: {
    backgroundColor: `color-mix(in oklab, ${marks.due} 20%, transparent)`,
    color: tokens.warningForeground,
  },
  dot: {
    width: 7,
    height: 7,
    flexShrink: 0,
    borderRadius: 4,
    backgroundColor: marks.due,
    display: { default: 'inline-block', [breakpoints.phone]: 'none' },
  },
})

/** a word on what is not as it mostly is: put away, never published, or ahead of what was */
export function StandingTag({
  formula: { status, standing },
}: {
  readonly formula: Pick<ListedFormula, 'status' | 'standing'>
}) {
  if (status === 'archived') return <span {...stylex.props(styles.tag)}>{m.status_archived()}</span>
  if (standing === 'unpublished') {
    return <span {...stylex.props(styles.tag)}>{m.state_draft()}</span>
  }
  return standing === 'ahead' ? (
    <span {...stylex.props(styles.tag, styles.due)}>{m.editor_draftUnpublished()}</span>
  ) : null
}

/** the same where there is room for a mark alone */
export function StandingMark({ formula }: { readonly formula: ListedFormula }) {
  if (formula.standing === 'ahead' && formula.status === 'active') {
    return (
      <span
        role="img"
        aria-label={m.state_ahead()}
        title={m.state_ahead()}
        {...stylex.props(styles.dot)}
      />
    )
  }
  return formula.status === 'active' ? <StandingTag formula={formula} /> : null
}
