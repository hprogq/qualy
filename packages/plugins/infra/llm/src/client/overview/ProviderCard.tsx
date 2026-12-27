import * as stylex from '@stylexjs/stylex'
import { linkStyles } from '@qualy/ui/link-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ProviderView } from '../../api.ts'
import { modelFacts } from '../facts.ts'
import { grid } from './grid.ts'
import * as m from '#messages'

// Whoever works for the abilities: who they are, where it happens, with what,
// and what their own rules say about keeping and training. Nothing is
// asserted that their record does not say.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const wire = `color-mix(in oklab, ${tokens.foreground} 46%, ${tokens.surface})`

const styles = stylex.create({
  card: {
    position: 'relative',
    borderRadius: 12,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}, 0 1px 2px oklch(0 0 0 / 0.035)`,
  },
  none: {
    display: 'grid',
    minHeight: 132,
    placeContent: 'center',
    padding: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
    backgroundColor: 'transparent',
    boxShadow: 'none',
    fontWeight: 600,
    textAlign: 'center',
  },
  head: {
    paddingBlock: '13px 12px',
    paddingInline: 16,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  name: { display: 'block', fontWeight: 600, lineHeight: '22px' },
  company: {
    display: 'block',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: 14,
    rowGap: 7,
    margin: 0,
    paddingBlock: '12px 14px',
    paddingInline: 16,
    fontSize: 13,
    lineHeight: '20px',
  },
  fact: { display: 'contents' },
  what: { color: tokens.mutedForeground, whiteSpace: 'nowrap' },
  value: { minWidth: 0, margin: 0, overflowWrap: 'anywhere' },
  moved: { fontWeight: 500, color: tokens.warningForeground },
  links: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 16,
    rowGap: 4,
    paddingBlockEnd: 14,
    paddingInline: 16,
    fontSize: 13,
  },
  port: {
    position: 'absolute',
    zIndex: 2,
    insetInlineStart: -7.5,
    width: 15,
    height: 15,
    marginBlockStart: -7.5,
    borderRadius: '50%',
    // half of it stands on the ground beside the card
    backgroundImage: `linear-gradient(90deg, ${tokens.surfaceInset} 50%, ${tokens.surface} 50%)`,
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
  at: (top: number) => ({ insetBlockStart: top }),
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
})

/** its agreement and what it says of privacy; the annex of ours names all there are */
const FIRST = 2

export function ProviderCard({
  provider,
  port,
  moved = false,
}: {
  /** null where nobody is set up to work for it */
  provider: ProviderView | null
  port?: { readonly at: number; readonly tone: 'on' | 'due' | 'off' }
  /** where it happens has changed, and is still to be confirmed */
  moved?: boolean
}) {
  if (provider === null)
    return <div {...stylex.props(styles.card, styles.none)}>{m.processing_none()}</div>
  const { name, company, region, training, retention, sources, models } = provider
  const facts = [
    [m.processing_region(), region] as const,
    ...modelFacts(models),
    ...(training === '' ? [] : [[m.processing_training(), training] as const]),
    ...(retention === '' ? [] : [[m.processing_retention(), retention] as const]),
  ]
  return (
    <div data-provider={provider.provider} {...stylex.props(styles.card)}>
      {port !== undefined && (
        <span
          aria-hidden
          {...stylex.props(
            styles.port,
            styles.at(port.at),
            port.tone === 'off' && styles.portOff,
            port.tone === 'due' && styles.portDue,
            grid.wired,
          )}
        />
      )}
      <div {...stylex.props(styles.head)}>
        <span {...stylex.props(styles.name)}>{name}</span>
        {company !== '' && <span {...stylex.props(styles.company)}>{company}</span>}
      </div>
      <dl {...stylex.props(styles.facts)}>
        {facts.map(([what, value], at) => (
          <div key={what} {...stylex.props(styles.fact)}>
            <dt {...stylex.props(styles.what)}>{what}</dt>
            <dd {...stylex.props(styles.value, moved && at === 0 && styles.moved)}>{value}</dd>
          </div>
        ))}
      </dl>
      {sources.length > 0 && (
        <div {...stylex.props(styles.links)}>
          {sources.slice(0, FIRST).map(({ title, url }) => (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noreferrer"
              {...stylex.props(linkStyles.link)}
            >
              {title}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
