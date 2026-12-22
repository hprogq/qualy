import * as stylex from '@stylexjs/stylex'
import { Wordmark } from '@qualy/brand/wordmark'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { PageContainer } from '@qualy/ui/page-container'
import { SiteRegistrationLink } from './SiteRegistration.tsx'
import { hasSiteRegistration, useSiteRegistration } from './site-registration.ts'
import * as m from '#messages'

// The application's signature, once, under the page: the wordmark and its
// line. It belongs to the shell of the applications' own pages and to
// nothing else - a workspace somebody has entered does not sign every
// screen - and it sits at the foot of the viewport when the page is short,
// after the page when it is not.
//
// The foot takes no share of the shell's height: the page above it is the
// one thing that grows. It was once a page container itself, and a page
// container grows - so a short page and its foot split the viewport
// between them, and the foot stood in the middle of the screen. Its line
// and its words keep to the page's own measure, like everything above.

const styles = stylex.create({
  foot: {
    // Not on a phone. The signature is a desktop courtesy under the last
    // row, and on a narrow screen it sits right above the real navigation,
    // which the reader reaches by scrolling past the content they came for.
    display: { default: null, [breakpoints.phone]: 'none' },
    flexShrink: 0,
    width: '100%',
    paddingTop: 22,
    paddingBottom: 24,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  // One line at every width. What does not fit is dropped whole, never
  // wrapped under the rest or cut mid-word: the line first, then the
  // public-security record; the ICP record, which every site must show,
  // stays at the end of the measure.
  row: {
    display: 'flex',
    alignItems: 'center',
    paddingTop: 22,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: `color-mix(in oklch, ${tokens.foreground} 8%, transparent)`,
  },
  brand: { display: 'flex', flexShrink: 0, color: tokens.foreground },
  // A box one line tall whose content wraps: an empty first item holds the
  // line, and content too wide for the room the box is given drops to the
  // line below, out of sight, rather than overflowing beside it.
  yielding: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    minWidth: 0,
    height: 18,
    overflow: 'hidden',
    lineHeight: '18px',
  },
  // the line takes only the room left over, so it is the first to go
  spare: { flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  // the second record gives way before the first
  giving: { flexShrink: 1, justifyContent: 'flex-end' },
  hold: { width: 0, height: 18 },
  // the gap a dropped item leaves is its own, inside its box
  spaced: { paddingInlineStart: 24 },
  words: { paddingInlineStart: 12, whiteSpace: 'nowrap', color: tokens.mutedForeground },
  last: { flexShrink: 0 },
  // the records end the measure, and give way only inside themselves
  records: {
    display: 'flex',
    minWidth: 0,
    flexShrink: 1,
    alignItems: 'center',
    paddingInlineStart: 24,
  },
})

export function AppFooter() {
  const registration = useSiteRegistration()
  return (
    <footer data-shell-foot="" {...stylex.props(styles.foot)}>
      <PageContainer>
        <div {...stylex.props(styles.row)}>
          <div {...stylex.props(styles.brand)}>
            <Wordmark height={12} title="Qualy" />
          </div>
          <div {...stylex.props(styles.yielding, styles.spare)}>
            <span aria-hidden {...stylex.props(styles.hold)} />
            <span {...stylex.props(styles.words)}>{m.footer_tagline()}</span>
          </div>
          {hasSiteRegistration(registration) && (
            <div data-testid="site-registration" {...stylex.props(styles.records)}>
              {registration?.publicSecurity !== undefined && (
                <div {...stylex.props(styles.yielding, styles.giving)}>
                  <span aria-hidden {...stylex.props(styles.hold)} />
                  <span {...stylex.props(registration.icp !== undefined && styles.spaced)}>
                    <SiteRegistrationLink
                      kind="publicSecurity"
                      value={registration.publicSecurity}
                    />
                  </span>
                </div>
              )}
              {registration?.icp !== undefined && (
                <span {...stylex.props(styles.last)}>
                  <SiteRegistrationLink kind="icp" value={registration.icp} />
                </span>
              )}
            </div>
          )}
        </div>
      </PageContainer>
    </footer>
  )
}
