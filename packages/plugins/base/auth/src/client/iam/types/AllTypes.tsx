import * as stylex from '@stylexjs/stylex'
import { IdCardIcon } from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioPart, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { Status } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { useList } from '@qualy/web-i18n'
import { type TickState, TickTable } from '@qualy/web-table/tick-table'
import { peopleAt, standsAt, takes, type TypeRules, type UserType } from './type-rules.ts'
import type { TypeDrafts } from './use-type-drafts.ts'
import * as m from '#messages'

// Every kind of person by the kinds of unit it may stand at and the ways it
// may sign in: one table, since the two are what a kind of person is.

const UNIT = 'unit:'
const WAY = 'way:'

const styles = stylex.create({
  // lines of the hand bring the page's margins themselves
  flush: {
    marginInline: { default: 0, [breakpoints.phone]: `calc(${layout.pageGutter} * -1)` },
    marginBlockStart: -22,
  },
})

export function AllTypes({
  rules,
  drafts,
  onOpen,
  onHeld,
}: {
  rules: TypeRules
  drafts: TypeDrafts
  onOpen: (userTypeId: string) => void
  /** a tick that people stand on was pressed, and cannot be taken away */
  onHeld: (type: UserType, orgTypeId: string) => void
}) {
  const listed = useList()
  const { userTypes, orgTypes, ways, capabilities } = rules
  if (userTypes.length === 0) {
    return <Nothing fills icon={IdCardIcon} title={m.types_none()} says={m.types_noneSays()} />
  }
  const byId = new Map(userTypes.map((type) => [type.id, type]))
  const cols = [
    ...orgTypes.map((one) => ({
      key: `${UNIT}${one.id}`,
      name: one.name,
      group: m.types_units(),
    })),
    ...ways.map((one) => ({ key: `${WAY}${one.id}`, name: one.name, group: m.types_ways() })),
  ]
  const at = (row: string, col: string): TickState => {
    const type = byId.get(row)!
    if (col.startsWith(WAY)) {
      const way = ways.find((one) => one.id === col.slice(WAY.length))!
      return takes(way, type.id) ? 'yes' : 'no'
    }
    const on = standsAt(type, col.slice(UNIT.length))
    if (type.placementPolicy.mode === 'tenant-root') return on ? 'quiet' : 'never'
    return on ? 'yes' : 'no'
  }
  return (
    <>
      <AtWidth from={768}>
        <FolioPart last>
          <TickTable
            label={m.types_title()}
            corner={m.types_column()}
            first={150}
            least={58}
            rows={userTypes.map((type) => ({
              key: type.id,
              name: type.name,
              under: m.types_people({ count: type.userCount }),
              quiet: type.status === 'disabled',
              onOpen: () => onOpen(type.id),
            }))}
            cols={cols}
            at={at}
            many={(row, col) =>
              col.startsWith(UNIT) ? peopleAt(byId.get(row)!, col.slice(UNIT.length)) : 0
            }
            why={(row, col) => {
              const type = byId.get(row)!
              if (!col.startsWith(UNIT)) return undefined
              const kind = orgTypes.find((one) => one.id === col.slice(UNIT.length))?.name ?? ''
              if (type.placementPolicy.mode === 'tenant-root') return m.types_rootOnly()
              const count = peopleAt(type, col.slice(UNIT.length))
              return count > 0 ? m.types_standing({ count, type: type.name, kind }) : undefined
            }}
            turned={{
              has: (row, col) => {
                if (col.startsWith(WAY)) return drafts.ways.has(row, col.slice(WAY.length))
                const type = byId.get(row)!
                const kind = col.slice(UNIT.length)
                return drafts.stands(type, kind) !== standsAt(type, kind)
              },
            }}
            may={(_, col) =>
              col.startsWith(UNIT) ? capabilities.canManage : capabilities.canArrangeWays
            }
            {...(capabilities.canManage || capabilities.canArrangeWays
              ? {
                  onTurn: (row: string, col: string) => {
                    const type = byId.get(row)!
                    if (col.startsWith(WAY)) return drafts.turnWay(type, col.slice(WAY.length))
                    const kind = col.slice(UNIT.length)
                    if (drafts.stands(type, kind) && peopleAt(type, kind) > 0) onHeld(type, kind)
                    else drafts.turnUnit(type, kind)
                  },
                }
              : {})}
          />
        </FolioPart>
      </AtWidth>
      <AtWidth below={768}>
        <FolioPart last>
          <div data-testid="user-types-lines" {...stylex.props(styles.flush)}>
            {userTypes.map((type) => {
              const kinds = orgTypes.filter((one) => drafts.stands(type, one.id))
              const open = ways.filter((way) => drafts.lets(type, way.id)).length
              return (
                <HandLine
                  key={type.id}
                  name={type.name}
                  beside={m.types_people({ count: type.userCount })}
                  under={
                    drafts.isOpen(type)
                      ? m.types_anywhere()
                      : m.types_standsAt({ names: listed(kinds.map(({ name }) => name)) })
                  }
                  end={
                    type.status === 'disabled' ? (
                      <Status tone="bad">{m.state_disabled()}</Status>
                    ) : type.states.shut > 0 ? (
                      <Status tone="warn">{m.state_shut()}</Status>
                    ) : (
                      m.types_wayCount({ count: open })
                    )
                  }
                  onOpen={() => onOpen(type.id)}
                />
              )
            })}
          </div>
        </FolioPart>
      </AtWidth>
    </>
  )
}
