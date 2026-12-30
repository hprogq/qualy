import type { RoundAsOf } from '@qualy/plugin-assessment/plugin'
import { centsOf } from '../amounts.ts'
import type { Side } from '../compare.ts'
import { itemsOf } from '../content.ts'
import { mainGroups } from '../paper.ts'
import { sheetOf } from '../sheet.ts'

/** a round as somebody reads it at a moment, put side by side as a publication of it would be */
export const sideAt = (round: RoundAsOf): Side => {
  const groups = mainGroups(round.groups)
  const items = new Map<string, Readonly<Record<string, string>>>()
  const unscored = new Set<string>()
  const rows = round.people.flatMap((person) => {
    const { account, participantId, userId, displayName, businessNo, units } = person
    if (account === null) {
      unscored.add(participantId)
      return []
    }
    items.set(participantId, itemsOf(participantId, account))
    const came = Object.fromEntries(
      account.groups.map(({ groupId, final }) => [groupId, centsOf(final)]),
    )
    return [
      {
        id: participantId,
        participantId,
        userId,
        name: displayName,
        number: businessNo,
        units,
        total: centsOf(account.total),
        parts: groups.map(({ id }) => came[id] ?? 0),
        groups: came,
      },
    ]
  })
  return { sheet: sheetOf(rows), items, unscored }
}
