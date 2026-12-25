import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { useList } from '@qualy/web-i18n'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Ring } from '@qualy/ui/ring'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import type { ItemDto } from '../entry/model.ts'
import { chainNamesOf } from '../entry/standing.ts'
import { StandingNotice } from '../entry/workspace/StandingNotice.tsx'
import { ClaimSections } from './ClaimSections.tsx'
import { GoneClaims } from './GoneClaims.tsx'
import { groupOf, type MineQuery } from './list-query.ts'
import { filedOn } from './tree.ts'
import type { MineView } from './view.ts'
import * as m from '#messages'

// The pieces the page of claims is made of at a desk and in the hand alike:
// the field that finds one, the key that narrows to what is new, and the
// claims themselves, or why there are none.

const styles = stylex.create({
  find: { width: { default: 232, [breakpoints.phone]: '100%' } },
  findGlyph: { width: 15, height: 15 },
  field: { height: { default: null, [breakpoints.phone]: 44 } },
  fresh: {
    display: 'inline-flex',
    height: { default: 28, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 7,
    marginInlineStart: { default: 8, [breakpoints.phone]: 0 },
    paddingInline: 10,
    borderRadius: tokens.radiusSm,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  freshOn: { backgroundColor: tokens.surfaceMuted },
  freshDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: tokens.danger },
  freshMany: { fontWeight: 600, color: tokens.foreground, fontVariantNumeric: 'tabular-nums' },
  none: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 14,
    paddingBlockStart: 84,
    paddingBlockEnd: 40,
    textAlign: 'center',
  },
  noneTitle: { fontSize: 16, lineHeight: '24px', fontWeight: 600 },
  noneSays: {
    margin: 0,
    maxWidth: 340,
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
  noticeSeat: { paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter } },
})

export function FindClaims({ query }: { query: MineQuery }) {
  return (
    <Input
      type="search"
      aria-label={m.mine_find()}
      placeholder={m.mine_find()}
      value={query.find}
      onChange={(event) => query.setFind(event.target.value)}
      lead={<SearchIcon aria-hidden {...stylex.props(styles.findGlyph)} />}
      wrapperXstyle={styles.find}
      className={stylex.props(styles.field).className}
    />
  )
}

/** only the ones with something new, and how many those are */
export function FreshKey({ query, many }: { query: MineQuery; many: number }) {
  if (many === 0 && !query.fresh) return null
  return (
    <button
      type="button"
      aria-pressed={query.fresh}
      data-testid="fresh-only"
      onClick={() => query.setFresh(!query.fresh)}
      {...stylex.props(styles.fresh, query.fresh && styles.freshOn)}
    >
      <span aria-hidden {...stylex.props(styles.freshDot)} />
      {m.claims_fresh()}
      <span {...stylex.props(styles.freshMany)}>{many}</span>
    </button>
  )
}

/** nothing filed on a question yet: what filing one comes to */
export function NoClaims({ item, group }: { item: ItemDto; group: string | null }) {
  const listed = useList()
  const steps = chainNamesOf(item).normal.map(
    (label, index) => label ?? m.entry_flowStep({ n: index + 1 }),
  )
  const files = filedOn(item)
  const withdrawn = item.status === 'voided'
  return (
    <div data-testid="item-empty" {...stylex.props(styles.none)}>
      <Ring size={84} pieces={[]} faint />
      <div {...stylex.props(styles.noneTitle)}>
        {(files ? m.mine_none : withdrawn ? m.mine_withdrawn : m.mine_noneQuiet)()}
      </div>
      <p {...stylex.props(styles.noneSays)}>
        {withdrawn
          ? m.mine_withdrawnSays()
          : !files
            ? m.mine_byOffice()
            : steps.length === 0
              ? m.mine_noneSaysDirect({ group: group ?? item.title })
              : m.mine_noneSays({ steps: listed(steps), group: group ?? item.title })}
      </p>
    </div>
  )
}

export function ScoreNotice({ own }: { own: OwnClaims }) {
  if (own.scoreless === null || own.scoreless === undefined) return null
  return (
    <div {...stylex.props(styles.noticeSeat)}>
      <StandingNotice
        error={own.scoreless}
        stale={own.standing !== null}
        retrying={own.retrying}
        onRetry={own.retry}
      />
    </div>
  )
}

/** the claims of what is open, or why there are none to show */
export function Lists({
  own,
  item,
  here,
  parts,
  query,
}: Pick<MineView, 'own' | 'item' | 'here' | 'parts' | 'query'>) {
  const gone = here.filter((claim) => claim.state === 'gone')
  const narrowed = item === null && (query.find.trim() !== '' || query.only !== null || query.fresh)
  return (
    <>
      {parts.length === 0 &&
        (item !== null ? (
          <NoClaims item={item} group={groupOf(own, item)} />
        ) : (
          <div data-testid="claims-none" {...stylex.props(styles.none)}>
            {narrowed ? (
              <>
                <p role="status" {...stylex.props(styles.noneSays)}>
                  {m.mine_noMatch()}
                </p>
                <Button variant="outline" onClick={query.clear}>
                  {m.mine_clear()}
                </Button>
              </>
            ) : (
              <>
                <Ring size={84} pieces={[]} faint />
                <div {...stylex.props(styles.noneTitle)}>{m.mine_none()}</div>
              </>
            )}
          </div>
        ))}
      <ClaimSections own={own} parts={parts} here={item !== null} />
      {!narrowed && (
        <GoneClaims
          claims={gone}
          here={item !== null}
          alone={item !== null && item.status === 'voided'}
        />
      )}
    </>
  )
}
