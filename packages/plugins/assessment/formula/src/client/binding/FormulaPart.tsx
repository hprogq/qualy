import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon, ChevronRightIcon } from 'lucide-react'
import { useLocale } from '@qualy/web-i18n'
import type { CalculatorEditorContext } from '@qualy/plugin-assessment/surfaces'
import { Button } from '@qualy/ui/button'
import { RiseLine } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { useBoundFormula } from '../use-bound-formula.ts'
import { ChooseFormula } from './ChooseFormula.tsx'
import { ParameterChips } from './ParameterChips.tsx'
import { parametersOf } from './parameters-of.ts'
import { useOffers } from './use-offers.ts'
import * as m from '#messages'

// The formula a question is scored by, where the question is set up: which one
// and which version of it, what it takes, and the way to another.

export const FORMULA_REF = 'formula@1'
/** as many of what it takes as are shown by their names */
const SHOWN = 14

const styles = stylex.create({
  card: { marginBlockStart: 14, borderRadius: 18, boxShadow: `0 0 0 1px ${tokens.border}` },
  head: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    paddingBlock: '18px 16px',
    paddingInline: { default: '22px 18px', [breakpoints.phone]: '16px 14px' },
  },
  words: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 220 },
  names: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 9, rowGap: 2 },
  name: {
    minWidth: 0,
    fontSize: 17,
    lineHeight: '25px',
    fontWeight: 600,
    letterSpacing: '-0.008em',
    overflowWrap: 'anywhere',
  },
  release: {
    flexShrink: 0,
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  says: {
    margin: 0,
    fontSize: 13.5,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
  },
  later: {
    display: 'inline-flex',
    height: { default: 28, [breakpoints.phone]: 36 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 2,
    paddingInline: '10px 7px',
    borderWidth: 0,
    borderRadius: 8,
    fontFamily: 'inherit',
    fontSize: 13,
    fontWeight: 500,
    color: tokens.warningForeground,
    backgroundColor: {
      default: `color-mix(in oklab, ${marks.due} 16%, transparent)`,
      ':hover': `color-mix(in oklab, ${marks.due} 26%, transparent)`,
    },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  small: { width: 13, height: 13 },
  takes: {
    display: 'flex',
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'flex-start',
    gap: { default: 16, [breakpoints.phone]: 10 },
    paddingBlock: '13px 14px',
    paddingInline: { default: '22px 10px', [breakpoints.phone]: 16 },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  many: {
    flexShrink: 0,
    fontSize: 13,
    lineHeight: '28px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  leads: { flexShrink: 0 },
  due: { color: tokens.warningForeground },
  on: { width: 14, height: 14 },
  none: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: 20,
  },
  quiet: { margin: 0, color: tokens.mutedForeground },
})

export function FormulaPart({ context }: { context: CalculatorEditorContext }) {
  const { batchId, itemId, calculator, disabled, owes, others = [], part, onChange } = context
  const locale = useLocale()
  const hand = useIsMobile()
  const versionId = (calculator.config as { versionId?: string } | null)?.versionId ?? null
  const { found, asked } = useBoundFormula({ batchId, itemId, versionId })
  // brought once somebody asks for it, or once there is a formula whose parameters are told
  const [asking, setAsking] = useState<{ readonly later: boolean } | null>(null)
  const shown = useLingering(asking)
  const [turn, setTurn] = useState(0)
  const offers = useOffers({ batchId, itemId, enabled: true, all: asking !== null })
  const bound = offers.versions.find((one) => one.versionId === versionId)
  const parameters = bound === undefined ? null : parametersOf(bound.parameters, locale)
  const choose = (later: boolean) => {
    setTurn((count) => count + 1)
    setAsking({ later })
  }
  const releaseOf = ({ releaseName, versionNo }: NonNullable<typeof found>) =>
    releaseName || m.binding_releaseNo({ no: versionNo })
  /** what it is on lines, as everything is in the hand */
  const lines = (
    <div data-testid="formula-part" data-version={versionId ?? ''}>
      <RiseLine
        id="formula"
        name={m.binding_title()}
        figure={
          <span {...stylex.props(versionId === null && owes !== undefined && styles.due)}>
            {versionId === null
              ? m.binding_none()
              : (found?.functionName ?? (asked ? '' : m.binding_unread()))}
          </span>
        }
        onPick={disabled ? undefined : () => choose(false)}
      />
      {found !== null && versionId !== null && (
        <RiseLine
          id="release"
          name={m.binding_release()}
          figure={
            found.later == null || disabled ? (
              releaseOf(found)
            ) : (
              <span {...stylex.props(styles.due)}>
                {m.binding_releaseLater({ release: releaseOf(found) })}
              </span>
            )
          }
          onPick={disabled ? undefined : () => choose(true)}
        />
      )}
      {parameters !== null && parameters.length > 0 && context.onParameters !== undefined && (
        <RiseLine
          id="parameters"
          name={m.binding_parameters()}
          figure={m.binding_many({ count: parameters.length })}
          onPick={context.onParameters}
        />
      )}
    </div>
  )
  return part({
    name: m.binding_title(),
    owes,
    children: (
      <>
        {hand ? (
          lines
        ) : (
          <div
            data-testid="formula-part"
            data-version={versionId ?? ''}
            {...stylex.props(styles.card)}
          >
            {versionId === null ? (
              <div {...stylex.props(styles.none)}>
                <p {...stylex.props(styles.quiet)}>{m.binding_none()}</p>
                {!disabled && <Button onClick={() => choose(false)}>{m.binding_choose()}</Button>}
              </div>
            ) : (
              <>
                <div {...stylex.props(styles.head)}>
                  <div {...stylex.props(styles.words)}>
                    <div {...stylex.props(styles.names)}>
                      <span {...stylex.props(styles.name)}>
                        {found?.functionName ?? (asked ? '' : m.binding_unread())}
                      </span>
                      {found !== null && (
                        <span {...stylex.props(styles.release)}>
                          {found.releaseName || m.binding_releaseNo({ no: found.versionNo })}
                        </span>
                      )}
                    </div>
                    {found !== null && (found.functionDescription ?? '') !== '' && (
                      <p {...stylex.props(styles.says)}>{found.functionDescription}</p>
                    )}
                  </div>
                  {!disabled && found?.later != null && (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      data-testid="formula-later"
                      onClick={() => choose(true)}
                      {...stylex.props(styles.later)}
                    >
                      {m.binding_later()}
                      <ChevronRightIcon aria-hidden {...stylex.props(styles.small)} />
                    </button>
                  )}
                  {!disabled && (
                    <Button variant="outline" onClick={() => choose(false)}>
                      {m.binding_change()}
                    </Button>
                  )}
                </div>
                {parameters !== null && parameters.length > 0 && (
                  <div {...stylex.props(styles.takes)}>
                    <span {...stylex.props(styles.many)}>
                      {m.binding_takes({ count: parameters.length })}
                    </span>
                    <ParameterChips parameters={parameters} most={SHOWN} />
                    {context.onParameters !== undefined && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={context.onParameters}
                        className={stylex.props(styles.leads).className}
                      >
                        {disabled ? m.binding_seeParameters() : m.binding_setParameters()}
                        <ArrowRightIcon aria-hidden {...stylex.props(styles.on)} />
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
        {shown !== null && (
          <ChooseFormula
            key={turn}
            open={asking !== null}
            offers={offers}
            versionId={versionId}
            later={shown.later}
            uses={others.flatMap(({ title, calculator: { ref, config } }) =>
              ref === FORMULA_REF
                ? [{ title, versionId: (config as { versionId?: string } | null)?.versionId ?? '' }]
                : [],
            )}
            onUse={(next) => {
              onChange({ ref: FORMULA_REF, config: { versionId: next } })
              setAsking(null)
            }}
            onClose={() => setAsking(null)}
          />
        )}
      </>
    ),
  })
}
