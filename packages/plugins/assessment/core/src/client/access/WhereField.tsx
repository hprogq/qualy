import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { Input } from '@qualy/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { assessmentApi } from '../api.ts'
import { unitLabels } from '@qualy/web-table/unit-lines'
import type { Granting } from './use-granting.ts'
import * as m from '#messages'

// Where somebody is brought in: each at the unit of their own the role is
// held at, or everybody at the units that are named. A unit says how many
// review there already, where the role is one that reviews.

/** past as many units as this there is a field to find one */
const READABLE = 12
/** as many as are listed at once */
const LISTED = 200
const MAX_PAGE = '200'

const styles = stylex.create({
  field: { display: 'flex', flexDirection: 'column', gap: 8 },
  name: { fontSize: 14, lineHeight: '20px', fontWeight: 500 },
  says: { fontSize: 13, lineHeight: '20px', color: tokens.surfaceMutedForeground },
  due: { color: tokens.warningForeground },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  chip: {
    display: 'inline-flex',
    maxWidth: '100%',
    height: { default: 32, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 2,
    paddingInlineStart: 11,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceMuted,
  },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  drop: {
    display: 'grid',
    width: { default: 30, [breakpoints.phone]: 40 },
    height: '100%',
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: tokens.radiusMd,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  cross: { width: 13, height: 13 },
  add: { height: { default: 32, [breakpoints.phone]: 40 } },
  window: { gap: 0, padding: 0 },
  find: {
    padding: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  glyph: { width: 14, height: 14 },
  list: { maxHeight: 268, padding: 6, overflowY: 'auto', overscrollBehavior: 'contain' },
  row: {
    display: 'flex',
    minHeight: { default: 36, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 10,
    paddingInline: 10,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
  },
  many: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  foot: {
    padding: 6,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  every: { justifyContent: 'flex-start', width: '100%', height: 36 },
  none: { padding: 10, fontSize: 13, color: tokens.mutedForeground },
})

/** how many review at each unit in the role, where it is the role of a step */
const useReviewers = (batchId: string, roleId: string | null, asked: boolean) => {
  const query = useApiQuery(assessmentApi)
  const duties = useQuery({
    ...query.assessment.listDuties.queryOptions({
      params: { batchId },
      query: { page: '1', limit: MAX_PAGE },
    }),
    enabled: asked,
    staleTime: 60_000,
  })
  return useMemo(
    () =>
      new Map(
        (duties.data?.items ?? []).flatMap((duty) =>
          duty.unitId !== null && roleId !== null && duty.roleIds.includes(roleId)
            ? [[duty.unitId, duty.reviewers.length] as const]
            : [],
        ),
      ),
    [duties.data, roleId],
  )
}

export function WhereField({ batchId, granting }: { batchId: string; granting: Granting }) {
  const { role, types, units, sole, where, named, plan, choosing } = granting
  const phone = useIsMobile()
  const [open, setOpen] = useState(false)
  const [words, setWords] = useState('')
  const reviewers = useReviewers(batchId, role?.id ?? null, open && (role?.steps.length ?? 0) > 0)
  // one name may be of several units: the one above tells them apart
  const labels = useMemo(() => unitLabels(granting.options.units), [granting.options.units])
  if (role === null) return null
  const nameOf = (id: string) => labels.get(id) ?? ''
  const found = units.filter(({ id }) =>
    nameOf(id).toLowerCase().includes(words.trim().toLowerCase()),
  )
  const turn = (id: string) =>
    granting.setNamed(named.includes(id) ? named.filter((one) => one !== id) : [...named, id])
  const way = where === 'named' ? 'named' : where.own
  return (
    <div role="group" aria-label={m.access_columnUnit()} {...stylex.props(styles.field)}>
      <span {...stylex.props(styles.name)}>{m.access_columnUnit()}</span>
      {sole !== null ? (
        <span>{nameOf(sole.id)}</span>
      ) : units.length === 0 ? (
        <span {...stylex.props(styles.says, styles.due)}>{m.access_noUnits()}</span>
      ) : (
        <>
          <div>
            <ToggleGroup
              aria-label={m.access_columnUnit()}
              size={phone ? 'touch' : 'sm'}
              value={way}
              onValueChange={(next) =>
                granting.setWhere(next === 'named' ? 'named' : { own: next })
              }
            >
              {[
                ...types.map(({ id, name }) => (
                  <ToggleGroupItem key={id} value={id}>
                    {m.access_ownUnit({ type: name })}
                  </ToggleGroupItem>
                )),
                <ToggleGroupItem key="named" value="named">
                  {m.access_namedUnits()}
                </ToggleGroupItem>,
              ]}
            </ToggleGroup>
          </div>
          {where === 'named' ? (
            <div {...stylex.props(styles.chips)}>
              {named.map((id) => (
                <span key={id} data-unit={id} {...stylex.props(styles.chip)}>
                  <span title={nameOf(id)} {...stylex.props(styles.cut)}>
                    {nameOf(id)}
                  </span>
                  <button
                    type="button"
                    aria-label={m.choosing_drop({ name: nameOf(id) })}
                    onClick={() => turn(id)}
                    {...stylex.props(styles.drop)}
                  >
                    <XIcon aria-hidden {...stylex.props(styles.cross)} />
                  </button>
                </span>
              ))}
              <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    data-testid="add-unit"
                    className={stylex.props(styles.add).className}
                  >
                    <PlusIcon aria-hidden />
                    {m.access_add()}
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  aria-label={m.access_namedUnits()}
                  align="start"
                  width={360}
                  fitViewport
                  xstyle={styles.window}
                >
                  {units.length > READABLE && (
                    <div {...stylex.props(styles.find)}>
                      <Input
                        type="search"
                        aria-label={m.table_findUnit()}
                        placeholder={m.table_unitName()}
                        value={words}
                        onChange={(event) => setWords(event.target.value)}
                        lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
                      />
                    </div>
                  )}
                  <div {...stylex.props(styles.list)}>
                    {found.slice(0, LISTED).map(({ id }) => {
                      const many = reviewers.get(id)
                      return (
                        <label key={id} data-unit={id} {...stylex.props(styles.row)}>
                          <Checkbox checked={named.includes(id)} onCheckedChange={() => turn(id)} />
                          <span title={nameOf(id)} {...stylex.props(styles.cut)}>
                            {nameOf(id)}
                          </span>
                          {many !== undefined && (
                            <span {...stylex.props(styles.many, many === 0 && styles.due)}>
                              {many === 0
                                ? m.access_dutyVacant()
                                : m.access_reviewersMany({ count: many })}
                            </span>
                          )}
                        </label>
                      )
                    })}
                    {found.length === 0 && (
                      <div {...stylex.props(styles.none)}>{m.table_noUnit()}</div>
                    )}
                    {found.length > LISTED && (
                      <div {...stylex.props(styles.none)}>
                        {m.people_moreUnits({ count: found.length - LISTED })}
                      </div>
                    )}
                  </div>
                  {found.length > 1 && (
                    <div {...stylex.props(styles.foot)}>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          granting.setNamed(
                            found.every(({ id }) => named.includes(id))
                              ? named.filter((id) => !found.some((one) => one.id === id))
                              : [...new Set([...named, ...found.map(({ id }) => id)])],
                          )
                        }
                        className={stylex.props(styles.every).className}
                      >
                        {found.every(({ id }) => named.includes(id))
                          ? m.access_noUnitsChosen()
                          : m.access_everyUnit({ count: found.length })}
                      </Button>
                    </div>
                  )}
                </PopoverContent>
              </Popover>
            </div>
          ) : (
            <span {...stylex.props(styles.says)}>
              {choosing.many === 0 || plan === undefined
                ? m.access_ownSays()
                : m.access_ownPlaced({
                    count: plan.people - plan.unplaced.length,
                    type: types.find(({ id }) => id === where.own)?.name ?? '',
                  })}
            </span>
          )}
          {plan !== undefined && plan.unplaced.length > 0 && (
            <span data-testid="unplaced" {...stylex.props(styles.says, styles.due)}>
              {m.access_unplaced({
                names: plan.unplaced
                  .slice(0, 3)
                  .map(({ name }) => name)
                  .join(m.records_pause()),
                count: plan.unplaced.length,
                type:
                  where === 'named' ? '' : (types.find(({ id }) => id === where.own)?.name ?? ''),
              })}
            </span>
          )}
        </>
      )}
    </div>
  )
}
