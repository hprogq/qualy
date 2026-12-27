import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { AsyncSection } from '@qualy/ui/admin'
import { FolioTabs } from '@qualy/ui/folio'
import { Tabs } from '@qualy/ui/tabs'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { accessApi } from '../api.ts'
import { AdministratorAsk, GivingFields } from '../roles/GivingFields.tsx'
import { type GivenRole, useGiving } from '../roles/use-giving.ts'
import { givingKey } from '../roles/words.ts'
import * as m from '#messages'

// Giving a role to people who are chosen already: which one on the left, of
// the ones the reader may give or will look for; on the right where they hold
// it.

const styles = stylex.create({
  about: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    color: tokens.surfaceMutedForeground,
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
  title: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    margin: 0,
    paddingBlock: '16px 8px',
    paddingInline: 20,
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 600,
  },
  roles: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    paddingInline: 10,
    paddingBlockEnd: 12,
    paddingBlockStart: { default: 0, [breakpoints.phone]: 8 },
  },
  role: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 46,
    alignItems: 'center',
    gap: 10,
    paddingBlock: 6,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 8,
    fontFamily: 'inherit',
    fontSize: 14,
    lineHeight: '20px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  on: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  not: {
    color: tokens.mutedForeground,
    backgroundColor: { default: 'transparent', ':hover': 'transparent' },
    cursor: 'default',
  },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'block', fontWeight: 500 },
  under: { display: 'block', fontSize: 13, lineHeight: '18px', color: tokens.mutedForeground },
  some: { flexShrink: 0, fontSize: 13, color: tokens.warningForeground },
  none: { margin: 0, paddingInline: 10, fontSize: 14, color: tokens.mutedForeground },
})

function Choosing({
  people,
  onDone,
  onClose,
}: {
  people: readonly { readonly id: string; readonly name: string }[]
  onDone: () => Promise<unknown>
  onClose: () => void
}) {
  const query = useApiQuery(accessApi)
  const failures = useLoadFailure()
  const listed = useList()
  const phone = useIsMobile()
  const [half, setHalf] = useState<'which' | 'what'>('which')
  const [role, setRole] = useState<GivenRole | null>(null)
  const [asking, setAsking] = useState(false)
  const userIds = people.map(({ id }) => id)
  const offered = useQuery({
    ...query.access.offerRoles.queryOptions({ payload: { userIds } }),
    staleTime: 30_000,
  })
  const all = offered.data?.roles ?? []
  // the ones that may be given, and after them the ones the reader looks for in vain
  const roles = [
    ...all.filter(({ refusal }) => refusal === null),
    ...all.filter(({ refusal }) => refusal !== null),
  ]
  const giving = useGiving({
    role,
    count: people.length,
    people: () => Promise.resolve(userIds),
    onDone,
    onClose,
  })
  const which = phone && half === 'which'
  const list = (
    <>
      <h3 {...stylex.props(styles.title)}>{m.give_which()}</h3>
      <div {...stylex.props(styles.roles)}>
        <AsyncSection
          pending={offered.isPending}
          error={offered.isError ? failures.of(offered.error) : null}
          retrying={offered.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void offered.refetch()}
        >
          {roles.length === 0 ? (
            <p {...stylex.props(styles.none)}>{m.give_none()}</p>
          ) : (
            <div role="listbox" aria-label={m.give_which()}>
              {roles.map((one) => {
                const why =
                  one.refusal === 'closed'
                    ? m.why_closed()
                    : one.refusal === 'authority'
                      ? m.give_notYours()
                      : one.unfit >= people.length
                        ? m.give_unfit()
                        : null
                const barred = why !== null
                return (
                  <button
                    key={one.id}
                    type="button"
                    role="option"
                    aria-selected={role?.id === one.id}
                    disabled={barred}
                    onClick={() => {
                      setRole(one)
                      giving.forget()
                    }}
                    {...stylex.props(
                      styles.role,
                      role?.id === one.id && styles.on,
                      barred && styles.not,
                    )}
                  >
                    <span {...stylex.props(styles.words)}>
                      <span {...stylex.props(styles.name)}>{one.name}</span>
                      <span {...stylex.props(styles.under)}>
                        {why ??
                          (one.kind === 'tenant'
                            ? m.role_wholeTenant()
                            : one.places === null
                              ? m.give_anywhere()
                              : m.give_places({ names: listed(one.places) }))}
                      </span>
                    </span>
                    {!barred && one.unfit > 0 && (
                      <span {...stylex.props(styles.some)}>
                        {m.give_someUnfit({ count: one.unfit })}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </AsyncSection>
      </div>
    </>
  )
  return (
    <>
      <WorkBody
        tabs={
          phone && (
            <Tabs value={half} onValueChange={(next) => setHalf(next as 'which' | 'what')}>
              <div {...stylex.props(styles.tabs)}>
                <FolioTabs
                  label={m.person_give()}
                  chosen={half}
                  tabs={[
                    { value: 'which', name: m.give_which() },
                    { value: 'what', name: m.role_what() },
                  ]}
                />
              </div>
            </Tabs>
          )
        }
        first={{ name: m.give_which(), width: 320, away: phone && !which, body: list }}
        second={{
          name: m.role_what(),
          away: which,
          body: (
            <GivingFields
              giving={giving}
              role={role}
              title={m.role_what()}
              single={people.length === 1}
            />
          ),
        }}
        foot={
          which
            ? {
                says: null,
                ready: false,
                key: m.role_next(),
                disabled: role === null,
                onAct: () => setHalf('what'),
              }
            : {
                says: giving.wants,
                ready: false,
                key: givingKey(giving),
                disabled: giving.wants !== null || giving.pending,
                onAct: () => (role?.administrator === true ? setAsking(true) : void giving.act()),
              }
        }
        onClose={onClose}
      />
      <AdministratorAsk
        open={asking}
        role={role}
        giving={giving}
        onClose={() => setAsking(false)}
      />
    </>
  )
}

/** gives a role to these people */
export function GivePeople({
  people,
  open,
  onDone,
  onClose,
}: {
  people: readonly { readonly id: string; readonly name: string }[]
  open: boolean
  onDone: () => Promise<unknown>
  onClose: () => void
}) {
  return (
    <WorkWindow
      open={open}
      testId="give-people"
      width="820px"
      title={m.person_give()}
      about={
        <span {...stylex.props(styles.about)}>
          {people.length === 1 ? people[0]!.name : m.give_toMany({ count: people.length })}
        </span>
      }
      onClose={onClose}
    >
      <Choosing people={people} onDone={onDone} onClose={onClose} />
    </WorkWindow>
  )
}
