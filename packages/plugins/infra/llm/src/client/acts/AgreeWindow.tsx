import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FileTextIcon } from 'lucide-react'
import { FolioTabs } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { waveAt, Words } from '@qualy/ui/outline'
import { Tabs } from '@qualy/ui/tabs'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { Declaration, TermsText } from '../Terms.tsx'
import * as m from '#messages'

// The agreement beside whatever it is confirmed for: the form it is written
// from, or what has changed in it. The word is given under the text that is
// on the screen and is taken back when that moves. In the hand one half
// follows the other.

const styles = stylex.create({
  first: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    paddingBlock: { default: 22, [breakpoints.phone]: 18 },
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
  },
  text: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    paddingBlock: { default: '26px 40px', [breakpoints.phone]: '18px 32px' },
    paddingInline: { default: 40, [breakpoints.phone]: layout.pageGutter },
    color: tokens.surfaceMutedForeground,
    outlineOffset: -2,
    transitionProperty: 'opacity',
    transitionDuration: '140ms',
  },
  stale: { opacity: 0.5 },
  measure: { maxWidth: 620 },
  tabs: {
    display: 'flex',
    flexShrink: 0,
    minHeight: 46,
    alignItems: 'center',
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  title: { lineHeight: '34px', marginBlockEnd: 14 },
  line: { fontSize: 14, lineHeight: '26px' },
})

export function AgreeWindow({
  title,
  about,
  first,
  text,
  stale,
  waits,
  asks,
  ready,
  agreed,
  onAgree,
  action,
  pending,
  onConfirm,
  onClose,
}: {
  title: string
  /** what the first half is called, where the halves take turns */
  about: string
  first: ReactNode
  /** the agreement; none while there is nothing to write it from */
  text: string | undefined
  /** it is of what the form said before */
  stale: boolean
  /** it is being written */
  waits: boolean
  /** what is still to be filled in before there is one, or why there is none */
  asks: ReactNode
  /** it is the one for what the form says now */
  ready: boolean
  agreed: boolean
  onAgree: (agreed: boolean) => void
  action: string
  pending: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const phone = useIsMobile()
  const [half, setHalf] = useState<'first' | 'text'>('first')
  const filling = phone && half === 'first'
  return (
    <WorkWindow open testId="ai-agree" width="70rem" title={title} onClose={onClose}>
      <WorkBody
        {...(phone
          ? {
              tabs: (
                <Tabs value={half} onValueChange={(next) => setHalf(next as typeof half)}>
                  <div {...stylex.props(styles.tabs)}>
                    <FolioTabs
                      label={title}
                      chosen={half}
                      tabs={[
                        { value: 'first', name: about },
                        { value: 'text', name: m.view_agreement() },
                      ]}
                    />
                  </div>
                </Tabs>
              ),
            }
          : {})}
        first={{
          name: about,
          width: 432,
          away: phone && half !== 'first',
          body: <div {...stylex.props(styles.first)}>{first}</div>,
        }}
        second={{
          name: m.view_agreement(),
          away: phone && half !== 'text',
          body:
            text !== undefined ? (
              <div
                role="region"
                tabIndex={0}
                aria-label={m.view_agreement()}
                aria-busy={stale}
                data-testid="ai-agreement"
                {...stylex.props(styles.text, stale && styles.stale)}
              >
                <div {...stylex.props(styles.measure)}>
                  <TermsText>{text}</TermsText>
                </div>
              </div>
            ) : waits ? (
              <div role="status" aria-label={m.ai_loading()} {...stylex.props(styles.text)}>
                <Words w={268} h={18} xstyle={styles.title} />
                {['92%', '97%', '64%', '88%', '95%', '93%', '38%', '90%'].map((w, at) => (
                  <Words key={w} w={w} xstyle={[styles.line, waveAt(at)]} />
                ))}
              </div>
            ) : (
              asks
            ),
        }}
        foot={{
          says: filling ? null : (
            <Declaration checked={agreed} disabled={!ready} onChange={onAgree}>
              {m.declare_agreement()}
            </Declaration>
          ),
          ready: true,
          key: filling ? m.agree_next() : action,
          disabled: filling ? text === undefined && !waits : !ready || !agreed || pending,
          onAct: filling ? () => setHalf('text') : onConfirm,
        }}
        onClose={onClose}
      />
    </WorkWindow>
  )
}

/** in place of an agreement that is not written yet: what it waits for */
export function NoText({ says, children }: { says: string; children?: ReactNode }) {
  return (
    <Nothing fills icon={FileTextIcon} title={says}>
      {children}
    </Nothing>
  )
}
