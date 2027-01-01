'use client'

import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon, XIcon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Button } from './button.tsx'
import { Dialog, DialogContent, DialogTitle } from './dialog.tsx'
import { Sheet, SheetContent, SheetTitle } from './sheet.tsx'
import { breakpoints } from '../theme/breakpoints.stylex.ts'
import { layout } from '../theme/layout.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'
import { useIsMobile } from '../hooks/use-mobile.ts'
import { useOpensAnswered } from '../hooks/use-opens-answered.ts'

// The window larger work is done in: a head that says what is
// done and on what, two halves side by side, and the act at the foot. In the
// hand it comes up from below, and one half stands in it at a time.

const styles = stylex.create({
  dialog: {
    gap: 0,
    padding: 0,
    height: 'min(720px, calc(100dvh - 48px))',
    overflow: 'hidden',
  },
  // as tall as what is in it, for as long as there is room
  fits: { height: 'auto', maxHeight: 'min(720px, calc(100dvh - 48px))' },
  sheet: {
    height: '91dvh',
    overflow: 'hidden',
    backgroundColor: tokens.surface,
  },
  head: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: { default: 14, [breakpoints.phone]: 8 },
    minHeight: { default: 66, [breakpoints.phone]: 56 },
    boxSizing: 'border-box',
    paddingBlock: { default: 12, [breakpoints.phone]: 6 },
    paddingInlineStart: { default: 26, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 16, [breakpoints.phone]: 4 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  title: {
    flexShrink: 0,
    fontSize: { default: 19, [breakpoints.phone]: 17 },
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
    whiteSpace: 'nowrap',
  },
  // a key before the title takes the margin the title would have had
  back: {
    width: 44,
    height: 44,
    flexShrink: 0,
    marginInlineStart: { default: -14, [breakpoints.phone]: -12 },
    marginInlineEnd: -10,
  },
  about: { display: 'flex', minWidth: 0, flexGrow: 1, alignItems: 'center', gap: 14 },
  close: {
    width: { default: 36, [breakpoints.phone]: 44 },
    height: { default: 36, [breakpoints.phone]: 44 },
    flexShrink: 0,
  },
  halves: { display: 'flex', minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  first: {
    display: 'flex',
    boxSizing: 'border-box',
    minWidth: 0,
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    borderInlineEndWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.border,
    backgroundColor: { default: tokens.background, [breakpoints.phone]: tokens.surface },
  },
  wide: (width: number) => ({ width: { default: width, [breakpoints.phone]: '100%' } }),
  away: { display: 'none' },
  second: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  foot: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'center',
    gap: 10,
    minHeight: 68,
    boxSizing: 'border-box',
    paddingBlock: {
      default: 12,
      [breakpoints.phone]: '10px max(12px, env(safe-area-inset-bottom))',
    },
    paddingInlineStart: { default: 26, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  says: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 200, [breakpoints.phone]: '100%' },
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
    fontVariantNumeric: 'tabular-nums',
  },
  ready: { fontWeight: 500, color: tokens.foreground },
  // in the hand a line that says nothing takes no room
  silent: { display: { default: 'block', [breakpoints.phone]: 'none' } },
  act: {
    height: { default: 38, [breakpoints.phone]: 48 },
    minWidth: { default: 96, [breakpoints.phone]: '100%' },
  },
  cancel: { height: 38, display: { default: 'inline-flex', [breakpoints.phone]: 'none' } },
  // in the hand the two answers share the foot
  answer: {
    display: 'inline-flex',
    justifyContent: 'center',
    height: { default: 38, [breakpoints.phone]: 48 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexShrink: 1,
    flexBasis: { default: 'auto', [breakpoints.phone]: '30%' },
  },
  answered: {
    minWidth: { default: 96, [breakpoints.phone]: 0 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexShrink: 1,
    flexBasis: { default: 'auto', [breakpoints.phone]: '30%' },
  },
})

export interface WorkFoot {
  /** what is still to be done, or what the act comes to once nothing is */
  readonly says: ReactNode
  readonly ready: boolean
  readonly key: string
  readonly disabled: boolean
  readonly onAct: () => void
  /** what the way out is called where it is an answer as well: that it stays as it is */
  readonly leave?: string | undefined
}

/** the halves and the act, under the head of the window */
export function WorkBody({
  tabs,
  first,
  second,
  foot,
  onClose,
}: {
  /** in the hand, the way from one half to the other, over them */
  tabs?: ReactNode
  /**
   * The halves, with how wide the first is. One that is left out leaves its
   * room to the other, and so does one that is `away`, which stays as
   * somebody left it.
   */
  first: {
    readonly name: string
    readonly width: number
    readonly body: ReactNode
    readonly away?: boolean
  } | null
  second: { readonly name: string; readonly body: ReactNode; readonly away?: boolean } | null
  /** null while there is nothing to be done yet: in the hand, with only the choice before the reader */
  foot: WorkFoot | null
  onClose: () => void
}) {
  return (
    <>
      {tabs}
      <div {...stylex.props(styles.halves)}>
        {first !== null && (
          <section
            aria-label={first.name}
            {...stylex.props(
              styles.first,
              styles.wide(first.width),
              first.away === true && styles.away,
            )}
          >
            {first.body}
          </section>
        )}
        {second !== null && (
          <section
            aria-label={second.name}
            {...stylex.props(styles.second, second.away === true && styles.away)}
          >
            {second.body}
          </section>
        )}
      </div>
      {foot !== null && (
        <div {...stylex.props(styles.foot)}>
          <span
            data-testid="work-says"
            {...stylex.props(
              styles.says,
              foot.ready && styles.ready,
              foot.says === null && styles.silent,
            )}
          >
            {foot.says}
          </span>
          <Button
            variant="outline"
            onClick={onClose}
            className={
              stylex.props(styles.cancel, foot.leave !== undefined && styles.answer).className
            }
          >
            {foot.leave ?? commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={foot.disabled}
            onClick={foot.onAct}
            className={
              stylex.props(styles.act, foot.leave !== undefined && styles.answered).className
            }
          >
            {foot.key}
          </Button>
        </div>
      )}
    </>
  )
}

export function WorkWindow({
  open: asked,
  waits = false,
  testId,
  width,
  title,
  about,
  fits = false,
  onBack,
  onClose,
  children,
}: {
  open: boolean
  /** what it cannot begin without is still being asked for: it opens with that */
  waits?: boolean
  testId: string
  width: string
  title: string
  /** what stands beside the title: which question it is about */
  about?: ReactNode
  /** no taller than what is in it, where that does not change under the reader */
  fits?: boolean
  /** from what was opened in it back to what that was chosen from */
  onBack?: (() => void) | undefined
  onClose: () => void
  children: ReactNode
}) {
  const phone = useIsMobile()
  const open = useOpensAnswered(asked, waits)
  // it does not change shape while it is open, whatever is done to the window
  const [risen] = useState(phone)
  const Title = risen ? SheetTitle : DialogTitle
  const face = (
    <>
      <div {...stylex.props(styles.head)}>
        {onBack !== undefined && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={commonMessages.action_back()}
            onClick={onBack}
            className={stylex.props(styles.back).className}
          >
            <ChevronLeftIcon aria-hidden size={20} />
          </Button>
        )}
        <Title className={stylex.props(styles.title).className}>{title}</Title>
        <div {...stylex.props(styles.about)}>{about}</div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={commonMessages.action_close()}
          onClick={onClose}
          className={stylex.props(styles.close).className}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      {children}
    </>
  )
  return risen ? (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        restfulFocus
        data-testid={testId}
        xstyle={styles.sheet}
      >
        {face}
      </SheetContent>
    </Sheet>
  ) : (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        size={width}
        showCloseButton={false}
        restfulFocus
        data-testid={testId}
        xstyle={[styles.dialog, fits && styles.fits]}
      >
        {face}
      </DialogContent>
    </Dialog>
  )
}
