import * as stylex from '@stylexjs/stylex'
import { CircleAlertIcon, Clock3Icon, XIcon } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { EASE } from './model.ts'
import { pageStyles } from './page-styles.ts'
import { useNotice } from './use-notice.ts'

// What became of a sign-in that came back without one.

const styles = stylex.create({
  noticeInfo: {
    backgroundColor: tokens.surfaceMuted,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  noticeBody: { fontSize: 13.5, lineHeight: 1.6, color: tokens.mutedForeground },
  noticeClose: {
    display: 'inline-flex',
    width: 26,
    height: 26,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 7,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: tokens.mutedForeground,
    cursor: 'pointer',
  },
})

export function Failure({
  failed,
  messages,
  onDismiss,
}: {
  failed: { _tag: string; retryAfterSeconds: number } | undefined
  messages: Readonly<Record<string, string>> | undefined
  onDismiss: () => void
}) {
  const notice = useNotice(failed, messages)
  return (
    <AnimatePresence initial={false}>
      {notice !== undefined && failed !== undefined && (
        <motion.div
          key={failed._tag}
          role={notice.tone === 'info' ? 'status' : 'alert'}
          data-testid="sign-in-failure"
          data-code={failed._tag}
          data-tone={notice.tone}
          {...stylex.props(
            pageStyles.notice,
            notice.tone === 'info' ? styles.noticeInfo : pageStyles.noticeDanger,
          )}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22, ease: EASE }}
        >
          {notice.tone === 'info' ? (
            <Clock3Icon size={18} aria-hidden {...stylex.props(pageStyles.noticeIcon)} />
          ) : (
            <CircleAlertIcon
              size={18}
              aria-hidden
              {...stylex.props(pageStyles.noticeIcon, pageStyles.noticeDangerIcon)}
            />
          )}
          <span {...stylex.props(pageStyles.noticeWords)}>
            <span {...stylex.props(pageStyles.noticeTitle)}>{notice.title}</span>
            {notice.body !== null && (
              <span {...stylex.props(styles.noticeBody)}>{notice.body}</span>
            )}
          </span>
          <button
            type="button"
            aria-label={m.login_dismiss()}
            {...stylex.props(styles.noticeClose)}
            onClick={onDismiss}
          >
            <XIcon size={14} aria-hidden />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
