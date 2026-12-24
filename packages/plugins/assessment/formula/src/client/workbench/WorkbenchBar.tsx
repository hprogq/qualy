import * as stylex from '@stylexjs/stylex'
import { useContext, type ReactNode } from 'react'
import { PageLink } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { ArrowLeftIcon } from 'lucide-react'
import { InPlaceOfShellBar, ShellTools } from './workbench-parts.tsx'
import { barStyles, workbenchStyles as w } from './workbench-styles.ts'

const styles = stylex.create({
  compactBar: { paddingInline: layout.pageGutter, gap: 6 },
  // a frozen state is not the draft, and the bar is where that is noticed:
  // a tint across the whole bar, with the same rule under it as any other
  barFrozen: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 7%, ${tokens.background})`,
  },
  barPhone: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 8,
    paddingTop: 6,
    paddingBottom: 12,
    paddingInline: layout.pageGutter,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  barRow: { display: 'flex', minHeight: 32, alignItems: 'center', gap: 8 },
  back: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingInline: 8,
    marginLeft: -8,
    borderRadius: tokens.radiusMd,
    fontSize: 13,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: null, ':hover': tokens.surfaceMuted },
    textDecoration: 'none',
  },
  // Balance the back link's eight pixels of end padding.
  rule: {
    width: 1,
    marginRight: 8,
    alignSelf: 'stretch',
    flexShrink: 0,
    backgroundColor: tokens.border,
  },
  headingFrozen: { paddingBlock: 4 },
  heading: { display: 'flex', minWidth: 0, flexShrink: 1, flexDirection: 'column', gap: 2 },
  headingPhone: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 4 },
  titleLine: { display: 'flex', minWidth: 0, height: 30, alignItems: 'center', gap: 8 },
  statusLine: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  actions: { display: 'flex', flexShrink: 0, alignItems: 'center', gap: 8 },
})

export function WorkbenchBar({
  narrow,
  frozen = false,
  backLabel,
  onBack,
  title,
  badge,
  status,
  actions,
  phoneActions,
  phoneMenu,
  shellMenu,
  titleRef,
}: {
  readonly narrow: boolean
  /** this bar stands over a state that cannot be edited */
  readonly frozen?: boolean
  readonly backLabel: string
  /** where the way back goes, when it is not the list of formulas */
  readonly onBack?: () => void
  readonly title: ReactNode
  readonly badge?: ReactNode
  readonly status?: ReactNode
  /** what a wide bar holds at its right edge */
  readonly actions?: ReactNode
  /** what a phone's bar holds beside the way back */
  readonly phoneActions?: ReactNode
  readonly phoneMenu?: ReactNode
  /** joined to the assistant's key, while that key stands in this bar */
  readonly shellMenu?: ReactNode
  readonly titleRef?: (node: HTMLElement | null) => void
}) {
  const compact = narrow && !frozen
  const first = useContext(InPlaceOfShellBar)
  const back =
    onBack === undefined ? (
      <PageLink
        page="assessment-formula/list"
        aria-label={backLabel}
        className={stylex.props(styles.back).className}
      >
        <ArrowLeftIcon size={15} aria-hidden />
        {compact ? null : <span>{backLabel}</span>}
      </PageLink>
    ) : (
      <button
        type="button"
        data-testid="formula-back-to-draft"
        onClick={onBack}
        {...stylex.props(styles.back)}
      >
        <ArrowLeftIcon size={15} aria-hidden />
        <span>{backLabel}</span>
      </button>
    )
  if (narrow && frozen) {
    return (
      <header {...stylex.props(styles.barPhone, styles.barFrozen)}>
        <div {...stylex.props(styles.barRow)}>
          {back}
          <span {...stylex.props(w.spring)} />
          {phoneActions}
          {phoneMenu}
        </div>
        <div ref={titleRef} {...stylex.props(styles.headingPhone)}>
          <div {...stylex.props(styles.titleLine)}>
            {title}
            {badge}
          </div>
          <div {...stylex.props(styles.statusLine)}>{status}</div>
        </div>
      </header>
    )
  }
  return (
    <header
      {...stylex.props(
        barStyles.bar,
        first && barStyles.first,
        compact && styles.compactBar,
        frozen && styles.barFrozen,
      )}
    >
      {back}
      {compact ? null : <span aria-hidden {...stylex.props(styles.rule)} />}
      <div ref={titleRef} {...stylex.props(styles.heading, frozen && styles.headingFrozen)}>
        <div {...stylex.props(styles.titleLine)}>
          {title}
          {badge}
        </div>
        {status === undefined ? null : <div {...stylex.props(styles.statusLine)}>{status}</div>}
      </div>
      <span {...stylex.props(w.spring)} />
      <div {...stylex.props(styles.actions)}>
        <ShellTools menu={shellMenu} />
        {compact ? (
          <>
            {phoneActions}
            {phoneMenu}
          </>
        ) : (
          actions
        )}
      </div>
    </header>
  )
}
