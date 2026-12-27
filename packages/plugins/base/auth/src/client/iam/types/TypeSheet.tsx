import * as stylex from '@stylexjs/stylex'
import {
  AsidePart,
  FactList,
  FolioAside,
  FolioBody,
  FolioNote,
  FolioPart,
  FolioSplit,
} from '@qualy/ui/folio'
import { Bone, waveAt, Words } from '@qualy/ui/outline'
import { Status } from '@qualy/ui/screen'
import { Switch } from '@qualy/ui/switch'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { userTypePart, type UserTypePartContext } from '@qualy/ui-contract'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { PageLink, UiSlot, type HoldDraft } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import { Shares } from '@qualy/web-table/shares'
import { TickCards } from '@qualy/web-table/tick-cards'
import { LoginMethodGlyph } from '../../sign-in/glyph.tsx'
import { peopleWho } from '../people-address.ts'
import { stateWords } from '../state-words.ts'
import {
  foundBy,
  peopleAt,
  STATES,
  type TypeRules,
  type UserType,
  type WayIn,
} from './type-rules.ts'
import type { TypeDrafts } from './use-type-drafts.ts'
import * as m from '#messages'

// One kind of person: the ways it may sign in and how each tells its people
// apart, the kinds of unit it may stand at, and what other parts of the
// product keep about it; beside them the people there are of it.

const styles = stylex.create({
  way: {
    display: 'grid',
    gridTemplateColumns: '20px minmax(0, 1fr) auto',
    alignItems: 'center',
    columnGap: 14,
    minHeight: 58,
    paddingBlock: 9,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  strong: { fontWeight: 600 },
  under: {
    display: 'block',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  due: { color: tokens.warningForeground },
  quiet: { color: tokens.mutedForeground },
  anywhere: {
    display: 'flex',
    minHeight: 32,
    alignItems: 'center',
    gap: 10,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    cursor: 'pointer',
  },
  link: { color: 'inherit', textDecoration: { default: 'none', ':hover': 'underline' } },
})

/** how the way in tells somebody of the kind apart, and how many it could not */
function Finds({ way, type, on }: { way: WayIn; type: UserType; on: boolean }) {
  const number = useTerm(authTerms.businessNumber)
  if (way.by === 'binding') return m.types_byBinding()
  const fact = way.by === 'email' ? m.types_email() : number
  const lacking = type.userCount - foundBy(way, type)
  if (type.userCount === 0) return m.types_by({ fact })
  return (
    <>
      {m.types_by({ fact })}
      <span {...stylex.props(on && lacking > 0 && styles.due)}>
        {lacking === 0
          ? m.types_byAll({ count: type.userCount })
          : m.types_byLacking({ count: lacking, fact })}
      </span>
    </>
  )
}

export function TypeSheet({
  rules,
  type,
  drafts,
  onHeld,
  hold,
}: {
  rules: TypeRules
  type: UserType
  drafts: TypeDrafts
  onHeld: (type: UserType, orgTypeId: string) => void
  hold: HoldDraft
}) {
  const when = useWhen()
  const { orgTypes, ways, capabilities } = rules
  const root = type.placementPolicy.mode === 'tenant-root'
  const open = drafts.isOpen(type)
  const cards = orgTypes.map((kind) => {
    const people = peopleAt(type, kind.id)
    return {
      key: kind.id,
      name: kind.name,
      on: drafts.stands(type, kind.id),
      moved: drafts.unitMoved(type, kind.id),
      many: people,
      why:
        people > 0
          ? m.types_standing({ count: people, type: type.name, kind: kind.name })
          : undefined,
    }
  })
  const states = STATES.filter((state) => type.states[state] > 0)
  const standing = orgTypes.filter((kind) => peopleAt(type, kind.id) > 0)
  const shut = type.states.shut
  return (
    <FolioSplit>
      <FolioBody data-testid="user-type-sheet">
        {type.status === 'disabled' ? (
          <FolioNote>{m.types_disabledSays()}</FolioNote>
        ) : (
          // what a change that is not saved yet would mend is told by the bar
          shut > 0 &&
          !ways.some((way) => drafts.ways.has(type.id, way.id)) && (
            <FolioNote due data-testid="user-type-shut">
              {ways.every((way) => !drafts.lets(type, way.id))
                ? m.types_shutAll({ count: shut })
                : m.types_shutSome({ count: shut })}
            </FolioNote>
          )
        )}
        <FolioPart name={m.types_ways()}>
          {ways.length === 0 ? (
            <span {...stylex.props(styles.quiet)}>{m.types_noWays()}</span>
          ) : (
            ways.map((way) => {
              const on = drafts.lets(type, way.id)
              return (
                <div key={way.id} data-testid={`way-${way.code}`} {...stylex.props(styles.way)}>
                  <LoginMethodGlyph code={way.code} name={way.name} icon={way.icon} />
                  <span>
                    <span {...stylex.props(styles.strong)}>{way.name}</span>
                    <span {...stylex.props(styles.under)}>
                      <Finds way={way} type={type} on={on} />
                    </span>
                  </span>
                  <Switch
                    checked={on}
                    disabled={!capabilities.canArrangeWays}
                    aria-label={way.name}
                    onCheckedChange={() => drafts.turnWay(type, way.id)}
                  />
                </div>
              )
            })
          )}
        </FolioPart>
        <FolioPart
          ruled
          name={m.types_units()}
          {...(root ? { note: m.types_rootOnly() } : {})}
          {...(root || !capabilities.canManage
            ? {}
            : {
                tools: (
                  <label {...stylex.props(styles.anywhere)}>
                    {m.types_anyUnit()}
                    <Switch
                      aria-label={m.types_anyUnit()}
                      checked={open}
                      onCheckedChange={() => drafts.turnOpen(type)}
                    />
                  </label>
                ),
              })}
        >
          {open ? (
            <span {...stylex.props(styles.quiet)}>{m.types_anyUnitSays()}</span>
          ) : (
            <TickCards
              label={m.types_units()}
              cards={cards}
              onTurn={
                root || !capabilities.canManage
                  ? undefined
                  : (orgTypeId) =>
                      drafts.stands(type, orgTypeId) && peopleAt(type, orgTypeId) > 0
                        ? onHeld(type, orgTypeId)
                        : drafts.turnUnit(type, orgTypeId)
              }
            />
          )}
        </FolioPart>
        <UiSlot
          token={userTypePart}
          context={{ userTypeId: type.id, name: type.name, hold } satisfies UserTypePartContext}
        />
      </FolioBody>
      <FolioAside label={m.types_about()}>
        <AsidePart first name={m.types_peopleOf({ count: type.userCount })}>
          {type.userCount === 0 ? (
            <span {...stylex.props(styles.quiet)}>{m.none()}</span>
          ) : (
            <Shares
              whole={type.userCount}
              of={states.map((state) => ({
                key: state,
                many: type.states[state],
                name: (
                  <PageLink
                    page="auth/users"
                    search={peopleWho({ type: type.id, state })}
                    unavailable={stateWords(state)}
                    className={stylex.props(styles.link).className}
                  >
                    {state === 'shut' ? (
                      <Status tone="warn">{stateWords(state)}</Status>
                    ) : (
                      stateWords(state)
                    )}
                  </PageLink>
                ),
              }))}
            />
          )}
        </AsidePart>
        {standing.length > 0 && (
          <AsidePart name={m.types_standingName()}>
            <Shares
              whole={type.userCount}
              of={standing.map((kind) => ({
                key: kind.id,
                many: peopleAt(type, kind.id),
                name: (
                  <PageLink
                    page="auth/users"
                    search={peopleWho({ type: type.id, kind: kind.id })}
                    unavailable={kind.name}
                    className={stylex.props(styles.link).className}
                  >
                    {kind.name}
                  </PageLink>
                ),
              }))}
            />
          </AsidePart>
        )}
        <AsidePart name={m.types_info()}>
          <FactList
            of={[
              [
                m.types_description(),
                type.description ?? <span {...stylex.props(styles.quiet)}>{m.none()}</span>,
              ],
              [m.types_createdAt(), when.day(Date.parse(type.createdAt))],
            ]}
          />
        </AsidePart>
      </FolioAside>
    </FolioSplit>
  )
}

/** the ways in of a type before they are here, each on a line as tall as it is going to be */
export function WaysWait() {
  return (
    <div aria-hidden>
      {[62, 84].map((width, at) => (
        <div key={at} {...stylex.props(styles.way, waveAt(at))}>
          <Bone w={20} h={20} />
          <span>
            <Words w={width} />
            <Words w={width * 2} h={9} xstyle={styles.under} />
          </span>
          <Bone w={34} h={18} />
        </div>
      ))}
    </div>
  )
}
