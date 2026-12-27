import { useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { AsidePart, FactList, FolioAside, FolioBody, FolioSplit } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { AsyncSection } from '@qualy/ui/admin'
import { waveAt, Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import type { SettingsView } from '../../api.ts'
import { llmApi } from '../api.ts'
import { operatorFacts, partsOf } from '../facts.ts'
import { TermsText } from '../Terms.tsx'
import * as m from '#messages'

// The agreement as it stands now, in full, with the parts of it by name; and
// between whom it stands, and who confirmed it when.

const styles = stylex.create({
  text: {
    maxWidth: 620,
    paddingBlock: { default: '24px 48px', [breakpoints.phone]: '18px 32px' },
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    color: tokens.surfaceMutedForeground,
  },
  // on a phone the text begins at once, and its parts are read down to
  parts: { display: { default: 'block', [breakpoints.phone]: 'none' } },
  part: {
    display: 'flex',
    boxSizing: 'border-box',
    width: 'calc(100% + 20px)',
    minHeight: 30,
    alignItems: 'center',
    gap: 10,
    marginInline: -10,
    paddingBlock: 4,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 7,
    fontFamily: 'inherit',
    fontSize: 13.5,
    lineHeight: '20px',
    textAlign: 'start',
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
    transitionProperty: 'background-color, color',
    transitionDuration: '120ms',
  },
  still: { cursor: 'default', backgroundColor: 'transparent' },
  reading: { fontWeight: 500, color: tokens.foreground, backgroundColor: tokens.hoverSurface },
  number: {
    width: 14,
    flexShrink: 0,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  waits: { fontSize: 14, lineHeight: '26px' },
  title: { lineHeight: '34px', marginBlockEnd: 14 },
})

/** as many as an agreement has, and about as long; its annex is the last of them */
const PARTS = [92, 92, 158, 132, 118, 92, 92, 160, 196]

function Waiting() {
  return (
    <div aria-hidden {...stylex.props(styles.text)}>
      <Words w={268} h={18} xstyle={styles.title} />
      {['92%', '97%', '64%', '88%', '95%', '93%', '38%', '90%', '96%', '71%'].map((w, at) => (
        <Words key={w} w={w} xstyle={[styles.waits, waveAt(at)]} />
      ))}
    </div>
  )
}

export function AgreementSheet({
  settings,
  onEdit,
}: {
  settings: SettingsView
  onEdit: () => void
}) {
  const query = useApiQuery(llmApi)
  const failures = useLoadFailure()
  const when = useWhen()
  const agreement = useQuery(query.llmFeatures.agreement.queryOptions())
  const { service, details, operator } = settings
  const { confirmed } = service
  const run = operatorFacts(operator)
  const text = useRef<HTMLDivElement | null>(null)
  const [reading, setReading] = useState(0)
  const body = agreement.data?.body
  const parts = body === undefined ? [] : partsOf(body)
  const headings = () => [...(text.current?.querySelectorAll<HTMLElement>('h4') ?? [])]
  useEffect(() => {
    const scroller = text.current?.closest<HTMLElement>('[data-slot="folio-body"]')
    if (body === undefined || scroller == null) return
    const look = () => {
      const { top } = scroller.getBoundingClientRect()
      const gone = headings().filter((one) => one.getBoundingClientRect().top - top < 60).length
      const over = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2
      setReading(over && scroller.scrollTop > 0 ? headings().length - 1 : Math.max(0, gone - 1))
    }
    look()
    scroller.addEventListener('scroll', look, { passive: true })
    return () => scroller.removeEventListener('scroll', look)
  }, [body])
  return (
    <FolioSplit>
      <FolioBody data-testid="ai-agreement" tabIndex={0}>
        <AsyncSection
          pending={agreement.isPending}
          error={agreement.isError ? failures.of(agreement.error) : null}
          retrying={agreement.isFetching}
          loadingLabel={m.ai_loading()}
          retryLabel={m.ai_retry()}
          onRetry={() => void agreement.refetch()}
          skeleton={<Waiting />}
        >
          <div ref={text} {...stylex.props(styles.text)}>
            <TermsText>{body ?? ''}</TermsText>
          </div>
        </AsyncSection>
      </FolioBody>
      <FolioAside label={m.agreement_about()}>
        {agreement.isPending && (
          <div aria-hidden {...stylex.props(styles.parts)}>
            <AsidePart first name={m.toc_title()}>
              {PARTS.map((width, at) => (
                <div key={at} {...stylex.props(styles.part, styles.still, waveAt(at))}>
                  <span {...stylex.props(styles.number)}>
                    {at < PARTS.length - 1 && <Words w={7} />}
                  </span>
                  <Words w={width} />
                </div>
              ))}
            </AsidePart>
          </div>
        )}
        {parts.length > 0 && (
          <div {...stylex.props(styles.parts)}>
            <AsidePart first name={m.toc_title()}>
              <nav aria-label={m.toc_title()}>
                {parts.map(({ number, name }, at) => (
                  <button
                    key={name}
                    type="button"
                    {...(at === reading ? { 'aria-current': 'true' as const } : {})}
                    onClick={() =>
                      headings()[at]?.scrollIntoView({
                        block: 'start',
                        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                          ? 'instant'
                          : 'smooth',
                      })
                    }
                    {...stylex.props(styles.part, at === reading && styles.reading)}
                  >
                    <span {...stylex.props(styles.number)}>{number}</span>
                    {name}
                  </button>
                ))}
              </nav>
            </AsidePart>
          </div>
        )}
        {details !== null && (
          <AsidePart
            name={m.institution_title()}
            tools={
              <button type="button" onClick={onEdit} {...stylex.props(linkStyles.link)}>
                {m.institution_edit()}
              </button>
            }
          >
            <FactList
              of={[
                [m.field_legalName(), details.legalName],
                [m.field_department(), details.department],
                [m.field_contactShort(), details.contact],
              ]}
            />
          </AsidePart>
        )}
        {run !== null && (
          <AsidePart name={m.operator_title()}>
            <FactList of={run} />
          </AsidePart>
        )}
        <AsidePart name={m.agreement_record()}>
          {confirmed === null ? (
            <span>{m.agreement_unconfirmed()}</span>
          ) : (
            <FactList
              of={[
                [m.agreed_at(), when.moment(Date.parse(confirmed.at))],
                [m.agreed_by(), confirmed.by.displayName],
              ]}
            />
          )}
        </AsidePart>
      </FolioAside>
    </FolioSplit>
  )
}
