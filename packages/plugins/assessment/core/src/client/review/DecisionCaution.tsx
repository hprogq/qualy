import * as stylex from '@stylexjs/stylex'
import type { Message } from '@qualy/i18n-contract'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { SideFace } from './use-faces.ts'

const styles = stylex.create({
  cautionCard: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: `color-mix(in oklab, ${tokens.warning} 35%, ${tokens.background})`,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 12%, ${tokens.background})`,
    paddingInline: 12,
    paddingBlock: 10,
  },
  cautionLine: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
  },
  cautionWords: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    fontSize: 13,
    lineHeight: 1.625,
    color: tokens.foreground,
  },
  cautionGo: {
    flexShrink: 0,
    fontSize: 13,
    fontWeight: 500,
    color: tokens.foreground,
    textDecorationLine: 'underline',
    textUnderlineOffset: 2,
  },
})

const UNSEEN: Readonly<Record<SideFace, Message>> = {
  flow: m.review_guardUnseenFlow,
  about: m.review_guardUnseenAbout,
}

/** a decision dialog's last quiet word: the faces that matter and are still unread */
export function DecisionCaution({
  faces,
  onGo,
}: {
  faces: readonly SideFace[]
  onGo: (face: SideFace) => void
}) {
  return (
    <div data-testid="decision-caution" {...stylex.props(styles.cautionCard)}>
      {faces.map((face) => (
        <span key={face} {...stylex.props(styles.cautionLine)}>
          <span {...stylex.props(styles.cautionWords)}>{UNSEEN[face]()}</span>
          <button type="button" {...stylex.props(styles.cautionGo)} onClick={() => onGo(face)}>
            {m.review_guardOpen()}
          </button>
        </span>
      ))}
    </div>
  )
}
