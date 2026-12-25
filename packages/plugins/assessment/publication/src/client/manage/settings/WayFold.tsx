import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PublicationAudience } from '../../api.ts'
import { wayOf } from '../words.ts'
import { WayPicture } from './WayPicture.tsx'
import * as m from '#messages'

// What people see besides their own result: four ways, each drawn as the page
// it makes.

const styles = stylex.create({
  ways: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 10,
    margin: 0,
    marginBlockStart: 2,
    padding: 0,
    border: 'none',
  },
  way: {
    display: 'flex',
    flexDirection: 'column',
    gap: 7,
    paddingBlock: '9px 8px',
    paddingInline: 9,
    borderRadius: 11,
    textAlign: 'start',
    backgroundColor: tokens.surface,
    outline: 'none',
    boxShadow: {
      default: `0 0 0 1px ${tokens.border}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
    transitionProperty: 'box-shadow',
    transitionDuration: '150ms',
    cursor: 'pointer',
  },
  on: {
    backgroundColor: tokens.surfaceMuted,
    boxShadow: {
      default: `0 0 0 1.5px ${tokens.foreground}`,
      ':focus-visible': `0 0 0 1.5px ${tokens.foreground}, 0 0 0 4px ${tokens.focusRing}`,
    },
  },
  name: { paddingInline: 2, fontSize: 13, lineHeight: '18px' },
  nameOn: { fontWeight: 600 },
})

const WAYS = [
  { list: false, ranks: false },
  { list: false, ranks: true },
  { list: true, ranks: false },
  { list: true, ranks: true },
] as const

export function WayFold({
  audience,
  onChoose,
}: {
  audience: PublicationAudience
  onChoose: (way: { readonly list: boolean; readonly ranks: boolean }) => void
}) {
  const [listed, ranked] = [audience.others !== 'none', audience.ranks.length > 0]
  const here = WAYS.findIndex(({ list, ranks }) => list === listed && ranks === ranked)
  return (
    <div
      role="radiogroup"
      aria-label={m.fold_way()}
      onKeyDown={(event) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
        if (by === undefined) return
        event.preventDefault()
        const next = (here + by + WAYS.length) % WAYS.length
        onChoose(WAYS[next]!)
        event.currentTarget.querySelectorAll('button')[next]?.focus()
      }}
      {...stylex.props(styles.ways)}
    >
      {WAYS.map((way, index) => {
        const { list, ranks } = way
        const on = index === here
        return (
          <button
            key={index}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            data-way={`${list ? 'list' : 'own'}${ranks ? '-ranks' : ''}`}
            onClick={() => onChoose(way)}
            {...stylex.props(styles.way, on && styles.on)}
          >
            <WayPicture list={list} ranks={ranks} />
            <span {...stylex.props(styles.name, on && styles.nameOn)}>
              {wayOf({ others: list ? 'groups' : 'none', ranks: ranks ? ['some'] : [] })}
            </span>
          </button>
        )
      })}
    </div>
  )
}
