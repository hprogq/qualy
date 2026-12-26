import * as stylex from '@stylexjs/stylex'
import { FileTextIcon, SearchIcon, StampIcon } from 'lucide-react'
import { useList } from '@qualy/web-i18n'
import { Button } from '@qualy/ui/button'
import { Nothing } from '@qualy/ui/nothing'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { BehindNotice } from '../claims/own/BehindNotice.tsx'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import type { ItemDto } from '../entry/model.ts'
import { chainNamesOf } from '../entry/standing.ts'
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
  notice: { marginBlockStart: 16 },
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
    <Nothing
      data-testid="item-empty"
      state={withdrawn ? 'shut' : 'none'}
      icon={files ? FileTextIcon : StampIcon}
      title={(files ? m.mine_none : withdrawn ? m.mine_withdrawn : m.mine_noneQuiet)()}
      says={
        withdrawn
          ? m.mine_withdrawnSays()
          : !files
            ? m.mine_byOffice()
            : steps.length === 0
              ? m.mine_noneSaysDirect({ group: group ?? item.title })
              : m.mine_noneSays({ steps: listed(steps), group: group ?? item.title })
      }
    />
  )
}

export function ScoreNotice({ own }: { own: OwnClaims }) {
  return <BehindNotice own={own} xstyle={styles.notice} />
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
          <Nothing
            data-testid="claims-none"
            state={narrowed ? 'narrowed' : 'none'}
            icon={FileTextIcon}
            title={(narrowed ? m.mine_noMatch : m.mine_none)()}
            says={(narrowed ? m.queue_noMatchSays : m.mine_noneHint)()}
          >
            {narrowed && (
              <Button variant="outline" onClick={query.clear}>
                {m.mine_clear()}
              </Button>
            )}
          </Nothing>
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
