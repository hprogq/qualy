import * as stylex from '@stylexjs/stylex'
import type { Message } from '@qualy/i18n-contract'
import { Kbd } from '@qualy/ui/kbd'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// The keys of the review desk, listed.

const styles = stylex.create({
  capWide: { width: '100%', justifyContent: 'center' },
  keysPanel: {
    position: 'absolute',
    right: 16,
    bottom: 80,
    zIndex: 10,
    display: 'flex',
    width: 320,
    flexDirection: 'column',
    gap: 10,
    borderRadius: `calc(${tokens.radiusLg} + 4px)`,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.background,
    padding: 16,
    boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
  },
  keysHead: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  keysTitle: {
    fontSize: 14,
    fontWeight: 600,
  },
  keysSpacer: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  keysToggle: {
    fontSize: 12,
    color: {
      default: tokens.mutedForeground,
      ':hover': tokens.foreground,
    },
  },
  keysList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  keysRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
  },
  keysKey: {
    width: 56,
    flexShrink: 0,
  },
  keysWord: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
  },
  keysFoot: {
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingTop: 8,
    fontSize: 12,
    lineHeight: 1.625,
    color: tokens.mutedForeground,
  },
})

/** the keyboard, spelled out; ? brings it and takes it away */
export function KeysPanel({ onClose }: { onClose: () => void }) {
  const keys: readonly [string, Message][] = [
    ['A', m.review_keyApprove],
    ['R', m.review_keyReject],
    ['E', m.review_keyEscalate],
    ['S', m.review_keySupplement],
    ['⌘↵', m.review_keySubmit],
    ['⌘Z', m.review_keyUndo],
    ['J / K', m.review_keyMove],
    ['Q', m.review_keyQueue],
    ['1–9', m.review_keyFiles],
    ['D', m.review_keyCompare],
    ['⇧D', m.review_keyVersions],
    ['H', m.review_keyTrail],
    ['⌥1–⌥9', m.review_keySiblings],
    ['Esc', m.review_keyCancel],
  ]
  return (
    <div {...stylex.props(styles.keysPanel)}>
      <div {...stylex.props(styles.keysHead)}>
        <p {...stylex.props(styles.keysTitle)}>{m.review_keysTitle()}</p>
        <span {...stylex.props(styles.keysSpacer)} />
        <button type="button" {...stylex.props(styles.keysToggle)} onClick={onClose}>
          {m.review_keysToggle()}
        </button>
      </div>
      <dl {...stylex.props(styles.keysList)}>
        {keys.map(([key, message]) => (
          <div key={key} {...stylex.props(styles.keysRow)}>
            <dt {...stylex.props(styles.keysKey)}>
              <Kbd className={stylex.props(styles.capWide).className}>{key}</Kbd>
            </dt>
            <dd {...stylex.props(styles.keysWord)}>{message()}</dd>
          </div>
        ))}
      </dl>
      <p {...stylex.props(styles.keysFoot)}>{m.review_keysFoot()}</p>
    </div>
  )
}
