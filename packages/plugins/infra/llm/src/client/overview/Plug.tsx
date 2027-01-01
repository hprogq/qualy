import { type FocusEvent, type PointerEvent, type ReactNode, useId, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { linkStyles } from '@qualy/ui/link-styles'
import { NamedIcon } from '@qualy/ui/named-icon'
import { Switch } from '@qualy/ui/switch'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import type { CapabilityState, ProviderView } from '../../api.ts'
import { type Stage, waitsFor } from '../stage.ts'
import { Cell } from './Cell.tsx'
import { ProviderCard } from './ProviderCard.tsx'
import { room, sizes } from './sizes.stylex.ts'
import { cardOf } from './wire-names.ts'
import { FromPort, ToPort, Wire, type Wired } from './Wires.tsx'
import * as m from '#messages'

// What is opened, and who the material goes to: a wire runs from an ability
// to whoever works for it, for as long as anything is sent there. Closing one
// lets go of its wire, and whatever holds the whole of it breaks them all.
//
// Several of them cross where many go to a few. Whatever the reader is at,
// an ability, a provider or a wire, stands out with everything it leads to.

const REDUCE = '@media (prefers-reduced-motion: reduce)'

const styles = stylex.create({
  abilities: { position: 'relative', display: 'grid', gap: sizes.gap },
  ability: {
    position: 'relative',
    display: 'grid',
    boxSizing: 'border-box',
    minHeight: sizes.tall,
    gridTemplateColumns: '20px minmax(0, 1fr) auto',
    alignItems: 'center',
    columnGap: 14,
    paddingBlock: 10,
    paddingInlineStart: 16,
    paddingInlineEnd: 9,
    borderRadius: 12,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}, 0 1px 2px oklch(0 0 0 / 0.035)`,
    transitionProperty: 'background-color, box-shadow',
    transitionDuration: { default: '180ms', [REDUCE]: '0s' },
  },
  // The reader is at it, or at something it goes to. In one column nothing
  // runs from the one to the other, and there is nothing to bring out.
  lit: {
    boxShadow: {
      default: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.foreground} 62%, ${tokens.surface}), 0 1px 2px oklch(0 0 0 / 0.035)`,
      [room.narrow]: `inset 0 0 0 1px ${tokens.border}, 0 1px 2px oklch(0 0 0 / 0.035)`,
    },
  },
  // one that is not opened lies flat
  flat: { backgroundColor: 'transparent', boxShadow: `inset 0 0 0 1px ${tokens.border}` },
  keyed: { paddingInlineEnd: 16 },
  glyph: { width: 20, height: 20, strokeWidth: 1.6, color: tokens.surfaceMutedForeground },
  quiet: { color: tokens.mutedForeground },
  words: { minWidth: 0 },
  name: { fontWeight: 600, lineHeight: '20px' },
  says: {
    margin: 0,
    marginBlockStart: 3,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  due: { color: tokens.warningForeground },
  review: { marginInlineStart: 6, color: 'inherit' },
  held: { display: 'inline-flex', borderRadius: 999 },
  providers: { display: 'grid', gap: 12 },
})

/** a switch nobody can turn for now says why, to a pointer and to the keyboard */
function Held({ why, children }: { why: string | undefined; children: ReactNode }) {
  if (why === undefined) return children
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} {...stylex.props(styles.held)}>
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{why}</TooltipContent>
    </Tooltip>
  )
}

/** what the reader is at: an ability, a provider, or the wire from the one to the other */
interface Near {
  readonly from?: number
  readonly to?: number
}
const at = (near: Near, from: number, to: number) =>
  (near.from ?? from) === from && (near.to ?? to) === to

export function Plug({
  abilities,
  providers,
  stage,
  spent = false,
  moved = false,
  onOpen,
  onTurn,
  onReview,
}: {
  abilities: readonly CapabilityState[]
  providers: readonly ProviderView[]
  stage: Stage
  /** nothing goes out for now, whatever is opened */
  spent?: boolean
  /** who the material goes to, or where, is what has to be confirmed */
  moved?: boolean
  /** the page of an ability */
  onOpen: (code: string) => void
  onTurn: (ability: CapabilityState, on: boolean) => void
  onReview: (ability: CapabilityState) => void
}) {
  const named = useId()
  const [near, setNear] = useState<Near | null>(null)
  const begun = stage !== 'before'
  const wired = begun && providers.length > 0
  const standing = (ability: CapabilityState): Wired =>
    !ability.enabled
      ? 'none'
      : stage === 'off'
        ? 'held'
        : spent || ability.state === 'paused'
          ? 'due'
          : 'on'
  const goes = abilities.flatMap((ability, from) =>
    providers.flatMap((provider, to) =>
      provider.capabilities.includes(ability.code) ? [{ ability, from, to }] : [],
    ),
  )
  /** the wires that stand out, and none of them where the reader is at nothing that has one */
  const lit = goes.filter(
    ({ ability, from, to }) => near !== null && standing(ability) !== 'none' && at(near, from, to),
  )
  const nearing = (where: Near) => ({
    onPointerEnter: (event: PointerEvent) => event.pointerType !== 'touch' && setNear(where),
    onPointerLeave: () => setNear(null),
    // and to the keyboard, wherever it stands within
    onFocusCapture: (event: FocusEvent) => event.target.matches(':focus-visible') && setNear(where),
    onBlurCapture: () => setNear(null),
  })
  const why =
    stage === 'off' ? m.ability_heldOff() : stage === 'paused' ? m.ability_heldPaused() : undefined
  return (
    <>
      <Cell
        side="left"
        name={stage === 'before' ? m.group_offered() : m.part_abilities()}
        data-testid="ai-abilities"
      >
        <div {...stylex.props(styles.abilities)}>
          {abilities.map((ability, from) => {
            const stands = standing(ability)
            const { code, name, available, enabled } = ability
            const waits = stage === 'on' ? waitsFor(ability) : null
            const begins = lit.some((one) => one.from === from)
            return (
              <div
                key={code}
                data-ability={code}
                data-stands={stands}
                data-lit={begins || undefined}
                {...nearing({ from })}
                {...stylex.props(
                  styles.ability,
                  begun && !enabled && styles.flat,
                  (!begun || waits === 'all') && styles.keyed,
                  begins && styles.lit,
                )}
              >
                <span {...stylex.props(!enabled && begun && styles.quiet)}>
                  <NamedIcon
                    name={ability.icon ?? 'sparkle'}
                    className={stylex.props(styles.glyph).className}
                  />
                </span>
                <span {...stylex.props(styles.words)}>
                  <button
                    type="button"
                    id={`${named}${code}`}
                    onClick={() => onOpen(code)}
                    {...stylex.props(linkStyles.link, styles.name)}
                  >
                    {name}
                  </button>
                  <p {...stylex.props(styles.says, waits !== null && styles.due)}>
                    {waits === 'all'
                      ? m.ability_paused()
                      : waits === 'some'
                        ? ability.takesEffect === null
                          ? m.ability_partly()
                          : m.ability_planned({ day: ability.takesEffect })
                        : available
                          ? ability.purpose
                          : m.ability_unconfigured()}
                    {waits === 'some' && (
                      <button
                        type="button"
                        onClick={() => onReview(ability)}
                        {...stylex.props(linkStyles.link, styles.review)}
                      >
                        {m.told_review()}
                      </button>
                    )}
                  </p>
                </span>
                {begun &&
                  (waits === 'all' ? (
                    <Button variant="outline" size="sm" onClick={() => onReview(ability)}>
                      {m.told_review()}
                    </Button>
                  ) : (
                    <Held why={why}>
                      <Switch
                        aria-labelledby={`${named}${code}`}
                        checked={enabled}
                        disabled={stage !== 'on' || (!enabled && !available)}
                        onCheckedChange={(on) => onTurn(ability, on)}
                      />
                    </Held>
                  ))}
                {wired && (
                  <FromPort
                    at={from}
                    tone={stands === 'on' || stands === 'due' ? stands : 'off'}
                    lit={begins}
                  />
                )}
              </div>
            )
          })}
          {abilities.length === 0 && <p {...stylex.props(styles.says)}>{m.ability_none()}</p>}
        </div>
      </Cell>
      <Cell side="right" name={m.processing_title()} data-testid="ai-processing">
        {providers.length === 0 ? (
          <ProviderCard provider={null} />
        ) : (
          <div {...stylex.props(styles.providers)}>
            {providers.map((provider, to) => (
              <ProviderCard
                key={`${provider.provider} ${provider.regionId}`}
                provider={provider}
                named={cardOf(to)}
                lit={lit.some((one) => one.to === to)}
                moved={moved}
                {...nearing({ to })}
              />
            ))}
          </div>
        )}
      </Cell>
      {wired &&
        providers.map((provider, to) => {
          const ends = goes.filter((one) => one.to === to)
          const tones = ends.map(({ ability }) => standing(ability))
          return (
            <ToPort
              key={`${provider.provider} ${provider.regionId}`}
              at={to}
              from={ends.filter(({ ability }) => ability.enabled).map(({ from }) => from)}
              tone={tones.includes('on') ? 'on' : tones.includes('due') ? 'due' : 'off'}
              lit={lit.some((one) => one.to === to)}
            />
          )
        })}
      {wired &&
        goes.map((one) => (
          <Wire
            key={`${one.ability.code} ${String(one.to)}`}
            from={one.from}
            to={one.to}
            stands={standing(one.ability)}
            lit={lit.includes(one)}
            quiet={lit.length > 0 && !lit.includes(one)}
            onNear={(here) => setNear(here ? { from: one.from, to: one.to } : null)}
          />
        ))}
    </>
  )
}
