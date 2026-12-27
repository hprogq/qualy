import { type ReactNode, useId, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { linkStyles } from '@qualy/ui/link-styles'
import { NamedIcon } from '@qualy/ui/named-icon'
import { Switch } from '@qualy/ui/switch'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import type { CapabilityState, ProviderView } from '../../api.ts'
import { conditionChanges } from '../condition-changes.ts'
import type { Stage } from '../stage.ts'
import { Cell } from './Cell.tsx'
import { BETWEEN, grid } from './grid.ts'
import { ProviderCard } from './ProviderCard.tsx'
import { sizes } from './sizes.stylex.ts'
import { GAP, seatOf, TALL, usePorts } from './use-ports.ts'
import * as m from '#messages'

// What is opened, and who the material goes to: a wire runs from an ability
// to whoever works for it, for as long as anything is sent there. Closing one
// lets go of its wire, and whatever holds the whole of it breaks them all.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const wire = `color-mix(in oklab, ${tokens.foreground} 46%, ${tokens.surface})`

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
    transitionDuration: { default: '240ms', [REDUCE]: '0s' },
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
    textWrap: 'pretty',
  },
  due: { color: tokens.warningForeground },
  held: { display: 'inline-flex', borderRadius: 999 },
  providers: { display: 'grid', gap: 12 },
  // ---- a port, and the ring of ground around it that keeps the edge clear ----
  port: {
    position: 'absolute',
    zIndex: 2,
    insetBlockStart: '50%',
    insetInlineEnd: -7.5,
    width: 15,
    height: 15,
    marginBlockStart: -7.5,
    borderRadius: '50%',
    backgroundColor: tokens.surface,
    '::after': {
      content: '""',
      position: 'absolute',
      inset: 3,
      borderRadius: '50%',
      backgroundColor: wire,
      transitionProperty: 'background-color, box-shadow',
      transitionDuration: { default: '240ms', [REDUCE]: '0s' },
    },
  },
  portOff: {
    '::after': {
      backgroundColor: tokens.surface,
      boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.foreground} 26%, ${tokens.surface})`,
    },
  },
  portDue: {
    '::after': {
      backgroundColor: tokens.surface,
      boxShadow: `inset 0 0 0 1.5px ${tokens.warning}`,
    },
  },
  // ---- the wires ----
  wires: {
    position: 'absolute',
    zIndex: 1,
    insetBlockStart: 0,
    insetInlineStart: '100%',
    overflow: 'visible',
    fill: 'none',
    pointerEvents: 'none',
  },
  line: {
    stroke: wire,
    strokeWidth: 1.5,
    strokeDasharray: 1,
    strokeDashoffset: 1,
    opacity: 0,
    transitionProperty: 'stroke-dashoffset, opacity',
    transitionDuration: { default: '460ms, 200ms', [REDUCE]: '0s' },
    transitionTimingFunction: 'cubic-bezier(0.3, 0.7, 0.2, 1)',
  },
  lineOn: { strokeDashoffset: 0, opacity: 1 },
  dots: {
    stroke: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeDasharray: '0.1 5',
    opacity: 0,
    transitionProperty: 'opacity',
    transitionDuration: { default: '240ms', [REDUCE]: '0s' },
  },
  dotsDue: { stroke: tokens.warning },
  dotsOn: { opacity: 1 },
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

/** how an ability stands towards whoever would work for it */
type Wired = 'on' | 'due' | 'held' | 'none'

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
  const host = useRef<HTMLDivElement | null>(null)
  const named = useId()
  const wired = stage !== 'before'
  const ports = usePorts(host, { abilities: abilities.length, providers: providers.length })
  const standing = (ability: CapabilityState): Wired =>
    !ability.enabled
      ? 'none'
      : stage === 'off'
        ? 'held'
        : stage === 'paused' || spent || ability.state === 'paused'
          ? 'due'
          : 'on'
  const goes = abilities.flatMap((ability, from) =>
    providers.flatMap((provider, to) =>
      provider.capabilities.includes(ability.code) ? [{ ability, from, to }] : [],
    ),
  )
  const seats = providers.map((_, to) =>
    seatOf(
      ports.to[to] ?? { top: 0, height: 0 },
      goes
        .filter((one) => one.to === to && one.ability.enabled)
        .flatMap(({ from }) => ports.from[from] ?? []),
    ),
  )
  const why =
    stage === 'off' ? m.ability_heldOff() : stage === 'paused' ? m.ability_heldPaused() : undefined
  return (
    <>
      <Cell
        side="left"
        name={stage === 'before' ? m.group_offered() : m.part_abilities()}
        data-testid="ai-abilities"
      >
        <div ref={host} {...stylex.props(styles.abilities)}>
          {abilities.map((ability) => {
            const stands = standing(ability)
            const { code, name, available, enabled } = ability
            const paused = stage === 'on' && ability.state === 'paused' && available
            const what = conditionChanges(ability)
              .map((change) => change.name)
              .join(m.list_and())
            return (
              <div
                key={code}
                data-ability={code}
                data-stands={stands}
                {...stylex.props(
                  styles.ability,
                  wired && !enabled && styles.flat,
                  (!wired || paused) && styles.keyed,
                )}
              >
                <span {...stylex.props(!enabled && wired && styles.quiet)}>
                  <NamedIcon
                    name={ability.icon ?? 'sparkles'}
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
                  <p {...stylex.props(styles.says, paused && styles.due)}>
                    {paused
                      ? m.ability_paused({ what })
                      : available
                        ? ability.purpose
                        : m.ability_unconfigured()}
                  </p>
                </span>
                {wired &&
                  (paused ? (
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
                {wired && providers.length > 0 && (
                  <span
                    aria-hidden
                    {...stylex.props(
                      styles.port,
                      (stands === 'none' || stands === 'held') && styles.portOff,
                      stands === 'due' && styles.portDue,
                      grid.wired,
                    )}
                  />
                )}
              </div>
            )
          })}
          {abilities.length === 0 && <p {...stylex.props(styles.says)}>{m.ability_none()}</p>}
          {wired && providers.length > 0 && (
            <svg
              aria-hidden
              width={BETWEEN}
              height={Math.max(1, abilities.length * (TALL + GAP))}
              {...stylex.props(styles.wires, grid.wired)}
            >
              {goes.map(({ ability, from, to }) => {
                const stands = standing(ability)
                const y = (ports.from[from] ?? 0) + 0.5
                const z = (ports.to[to]?.top ?? 0) + seats[to]! + 0.5
                const way = `M7 ${String(y)}C48 ${String(y)} 48 ${String(z)} 89 ${String(z)}`
                return (
                  <g key={`${ability.code} ${String(to)}`}>
                    <path
                      pathLength={1}
                      d={way}
                      {...stylex.props(styles.line, stands === 'on' && styles.lineOn)}
                    />
                    <path
                      d={way}
                      {...stylex.props(
                        styles.dots,
                        stands === 'due' && styles.dotsDue,
                        (stands === 'due' || stands === 'held') && styles.dotsOn,
                      )}
                    />
                  </g>
                )
              })}
            </svg>
          )}
        </div>
      </Cell>
      <Cell side="right" name={m.processing_title()} data-testid="ai-processing">
        {providers.length === 0 ? (
          <ProviderCard provider={null} />
        ) : (
          <div {...stylex.props(styles.providers)}>
            {providers.map((provider, to) => {
              const used = goes.filter((one) => one.to === to).map((one) => standing(one.ability))
              return (
                <ProviderCard
                  key={`${provider.provider} ${provider.regionId}`}
                  provider={provider}
                  moved={moved}
                  {...(wired
                    ? {
                        port: {
                          at: seats[to]!,
                          tone: used.includes('on') ? 'on' : used.includes('due') ? 'due' : 'off',
                        },
                      }
                    : {})}
                />
              )
            })}
          </div>
        )}
      </Cell>
    </>
  )
}
