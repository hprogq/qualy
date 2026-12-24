import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { pageStyles } from './page-styles.ts'

// What the views of the sign-in page are both made of.

const styles = stylex.create({
  back: {
    alignSelf: 'flex-start',
    display: 'inline-flex',
    height: 30,
    alignItems: 'center',
    gap: 6,
    marginInlineStart: -4,
    paddingInline: '4px 8px',
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    fontFamily: 'inherit',
    fontSize: 13.5,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  block: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    marginTop: 32,
    padding: '22px 20px 20px',
    borderRadius: 14,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  blockIcon: {
    display: 'inline-flex',
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    backgroundColor: tokens.background,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  blockTitle: { marginTop: 16, fontSize: 16, fontWeight: 600 },
  blockBody: { marginTop: 4, fontSize: 14, lineHeight: 1.6, color: tokens.mutedForeground },
})

export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" {...stylex.props(styles.back)} onClick={onClick}>
      <ArrowLeftIcon size={15} aria-hidden />
      {label}
    </button>
  )
}

/** a whole state in place of the ways in: nothing to choose, or nothing to show */
export function Block({
  testId,
  icon,
  tone,
  title,
  body,
  action,
}: {
  testId: string
  icon: ReactNode
  tone?: 'danger'
  title: string
  body: string
  action?: ReactNode
}) {
  return (
    <div data-testid={testId} {...stylex.props(styles.block)}>
      <span
        aria-hidden
        {...stylex.props(styles.blockIcon, tone === 'danger' && pageStyles.noticeDangerIcon)}
      >
        {icon}
      </span>
      <span {...stylex.props(styles.blockTitle)}>{title}</span>
      <span {...stylex.props(styles.blockBody)}>{body}</span>
      {action}
    </div>
  )
}
