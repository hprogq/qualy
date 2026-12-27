import { useEffect, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { type ChosenPeople, peoplePicker, type PeoplePickerContext } from '@qualy/ui-contract'
import { ConfirmDialog, Feedback, Field } from '@qualy/ui/admin'
import { FolioTabs, ToldNote } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { Tabs } from '@qualy/ui/tabs'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot, useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { UnitsField } from '@qualy/web-table/units-field'
import { accessApi } from '../api.ts'
import { type GrantRefusal, grantRefusalWords, whyNotWords } from '../rules/grant-words.ts'
import type { Role, RoleRules } from '../rules/role-rules.ts'
import { TermField } from './TermField.tsx'
import { useTerm } from './use-term.ts'
import * as m from '#messages'

// Giving one role to people: whom on the left; on the right where they hold
// it, how far it reaches and until when.

type Refused = Extract<GrantRefusal, { _tag: 'GRANTS_REFUSED' }>['refusals']

/** as many people as are given a role at one time */
const MOST = 500
/** as many of the ones who cannot hold it as are named */
const NAMED = 6

const styles = stylex.create({
  about: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    color: tokens.surfaceMutedForeground,
  },
  what: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 20,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    paddingBlock: { default: '16px 26px', [breakpoints.phone]: '16px 24px' },
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
  },
  title: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    margin: 0,
    marginBlockEnd: -8,
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 600,
  },
  tabs: {
    display: 'flex',
    flexShrink: 0,
    minHeight: 46,
    alignItems: 'center',
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  where: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10 },
  quiet: { fontSize: 13, color: tokens.mutedForeground },
  refused: { display: 'block' },
  why: { color: tokens.mutedForeground },
})

function Giving({
  role,
  rules,
  onDone,
  onClose,
}: {
  role: Role
  rules: RoleRules
  onDone: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(accessApi)
  const query = useApiQuery(accessApi)
  const phone = useIsMobile()
  const [half, setHalf] = useState<'who' | 'what'>('who')
  const [chosen, setChosen] = useState<ChosenPeople>({
    count: 0,
    people: () => Promise.resolve([]),
  })
  const org = role.kind === 'org'
  const [where, setWhere] = useState<'named' | 'own'>('named')
  const [unitIds, setUnitIds] = useState<readonly string[]>([])
  const [coverage, setCoverage] = useState<'self' | 'subtree'>('subtree')
  const term = useTerm()
  const [refused, setRefused] = useState<Refused>([])
  const [problem, setProblem] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const places = useQuery({
    ...query.access.getRolePlaces.queryOptions({ params: { roleId: role.id } }),
    enabled: org,
    staleTime: 60_000,
  })
  const units = useMemo(() => {
    const kinds = new Map(rules.orgTypes.map(({ id, name }) => [id, name]))
    const all = places.data?.units ?? []
    // the ones it can be held at, and the ones that lead to them
    const kept = new Set<string>()
    for (const { id, parentId, fits: may } of all.toReversed()) {
      if (!may && !kept.has(id)) continue
      kept.add(id)
      if (parentId !== null) kept.add(parentId)
    }
    return all
      .filter(({ id }) => kept.has(id))
      .map(({ id, name, parentId, orgTypeId, fits: may }) => ({
        id,
        name,
        parentId,
        fits: may,
        many: 0,
        within: 0,
        ...(kinds.has(orgTypeId) ? { kind: kinds.get(orgTypeId)! } : {}),
      }))
  }, [places.data, rules.orgTypes])
  const fits = useMemo(
    () => new Set(units.filter((unit) => unit.fits).map(({ id }) => id)),
    [units],
  )
  // the only unit it can be held at is no question
  const sole = fits.size === 1 ? [...fits] : null
  const named = sole ?? unitIds
  // somebody else, or somewhere else, is another question
  useEffect(() => {
    setRefused([])
    setProblem(null)
  }, [chosen, where, named.length, coverage])

  const give = useApiMutation({
    mutationFn: (userIds: readonly string[]) =>
      api.access.giveRole({
        payload: {
          roleId: role.id,
          userIds: [...userIds],
          at: !org
            ? { kind: 'tenant' }
            : where === 'own'
              ? { kind: 'own-unit', coverage }
              : { kind: 'org-nodes', orgNodeIds: [...named], coverage },
          validUntil: term.until,
        },
      }),
    onSuccess: async ({ given, already }) => {
      toast.success(
        already === 0
          ? m.role_given({ count: given })
          : m.role_givenAlready({ count: given, already }),
      )
      onClose()
      await onDone()
    },
    onError: (error) => {
      if (error._tag === 'GRANTS_REFUSED') setRefused(error.refusals)
      else setProblem(grantRefusalWords(error))
    },
  })
  const [reading, setReading] = useState(false)
  const act = async () => {
    setReading(true)
    const people = await chosen.people().finally(() => setReading(false))
    if (people === null) return
    const left = people.filter((id) => !refused.some(({ userId }) => userId === id))
    give.mutate(left)
  }
  const left = chosen.count - refused.length
  const wants =
    chosen.count === 0
      ? m.role_wantsPeople()
      : chosen.count > MOST
        ? m.role_wantsFewer({ count: MOST })
        : org && where === 'named' && named.length === 0
          ? m.role_wantsUnit()
          : term.missing
            ? m.role_wantsDay()
            : term.past
              ? m.error_grantTermPast()
              : left === 0
                ? m.role_wantsOthers()
                : null
  const types =
    role.holderPolicy.mode === 'unrestricted' || role.systemKey !== null
      ? {}
      : { userTypeIds: role.holderPolicy.userTypeIds }
  const whom = phone && half === 'who'
  return (
    <>
      <WorkBody
        tabs={
          phone && (
            <Tabs value={half} onValueChange={(next) => setHalf(next as 'who' | 'what')}>
              <div {...stylex.props(styles.tabs)}>
                <FolioTabs
                  label={m.role_giveTitle()}
                  chosen={half}
                  tabs={[
                    {
                      value: 'who',
                      name: m.role_whom(),
                      ...(chosen.count === 0 ? {} : { count: chosen.count }),
                    },
                    { value: 'what', name: m.role_what() },
                  ]}
                />
              </div>
            </Tabs>
          )
        }
        first={{
          name: m.role_whom(),
          width: 400,
          away: phone && !whom,
          body: (
            <UiSlot
              token={peoplePicker}
              context={
                {
                  title: m.role_whom(),
                  ...types,
                  onChange: setChosen,
                } satisfies PeoplePickerContext
              }
            />
          ),
        }}
        second={{
          name: m.role_what(),
          away: whom,
          body: (
            <div {...stylex.props(styles.what)}>
              <h3 {...stylex.props(styles.title)}>{m.role_what()}</h3>
              {org && (
                <>
                  <Field label={m.audit_at()} required>
                    {() =>
                      places.data === undefined ? (
                        <Skeleton height={34} width="60%" />
                      ) : sole !== null ? (
                        <span>{units.find(({ id }) => id === sole[0])?.name}</span>
                      ) : (
                        <div {...stylex.props(styles.where)}>
                          <ToggleGroup
                            aria-label={m.audit_at()}
                            size={phone ? 'touch' : 'sm'}
                            value={where}
                            onValueChange={(next) =>
                              next !== '' && setWhere(next as 'named' | 'own')
                            }
                          >
                            <ToggleGroupItem value="named">{m.role_atNamed()}</ToggleGroupItem>
                            <ToggleGroupItem value="own">{m.role_atOwn()}</ToggleGroupItem>
                          </ToggleGroup>
                          {where === 'named' ? (
                            <UnitsField
                              label={m.audit_at()}
                              units={units}
                              chosen={named}
                              may={(id) => fits.has(id)}
                              why={(id) =>
                                fits.has(id) ? undefined : m.role_unitUnfit({ name: role.name })
                              }
                              onChange={setUnitIds}
                            />
                          ) : (
                            <span {...stylex.props(styles.quiet)}>{m.role_atOwnSays()}</span>
                          )}
                        </div>
                      )
                    }
                  </Field>
                  <Field label={m.role_reach()}>
                    {() => (
                      <div {...stylex.props(styles.where)}>
                        <ToggleGroup
                          aria-label={m.role_reach()}
                          size={phone ? 'touch' : 'sm'}
                          value={coverage}
                          onValueChange={(next) =>
                            next !== '' && setCoverage(next as 'self' | 'subtree')
                          }
                        >
                          <ToggleGroupItem value="subtree">{m.role_withBelow()}</ToggleGroupItem>
                          <ToggleGroupItem value="self">{m.role_unitOnly()}</ToggleGroupItem>
                        </ToggleGroup>
                      </div>
                    )}
                  </Field>
                </>
              )}
              <TermField term={term} />
              {refused.length > 0 && (
                <ToldNote due data-testid="give-refused">
                  {m.role_refused({ count: refused.length })}
                  {refused.slice(0, NAMED).map((one) => (
                    <span key={one.userId} {...stylex.props(styles.refused)}>
                      {one.displayName}{' '}
                      <span {...stylex.props(styles.why)}>{whyNotWords(one.refusal)}</span>
                    </span>
                  ))}
                  {refused.length > NAMED && (
                    <span {...stylex.props(styles.refused, styles.why)}>
                      {m.role_refusedMore({ count: refused.length - NAMED })}
                    </span>
                  )}
                </ToldNote>
              )}
              <Feedback message={problem} />
            </div>
          ),
        }}
        foot={
          whom
            ? {
                says: null,
                ready: false,
                key: chosen.count === 0 ? m.role_next() : m.role_nextWith({ count: chosen.count }),
                disabled: chosen.count === 0,
                onAct: () => setHalf('what'),
              }
            : {
                says: wants,
                ready: false,
                key:
                  refused.length > 0 && left > 0
                    ? m.role_giveRest({ count: left })
                    : m.action_grant(),
                disabled: wants !== null || give.isPending || reading,
                onAct: () => (role.systemKey === null ? void act() : setAsking(true)),
              }
        }
        onClose={onClose}
      />
      <ConfirmDialog
        open={asking}
        title={m.role_giveAdminTitle({ name: role.name, count: left })}
        description={m.grants_administratorBody()}
        confirmLabel={m.action_grant()}
        cancelLabel={commonMessages.action_cancel()}
        pending={give.isPending || reading}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false)
          void act()
        }}
      />
    </>
  )
}

export function GiveRole({
  role,
  rules,
  open,
  onDone,
  onClose,
}: {
  role: Role
  rules: RoleRules
  open: boolean
  onDone: () => Promise<unknown>
  onClose: () => void
}) {
  return (
    <WorkWindow
      open={open}
      testId="give-role"
      width="860px"
      title={m.role_giveTitle()}
      about={<span {...stylex.props(styles.about)}>{role.name}</span>}
      onClose={onClose}
    >
      <Giving role={role} rules={rules} onDone={onDone} onClose={onClose} />
    </WorkWindow>
  )
}
