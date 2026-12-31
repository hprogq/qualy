import type { ItemOptions } from '../options.ts'
import type { StageDraft } from '../editor/draft/shape.ts'
import * as m from '#messages'

/** more roles than this are counted */
const ROLES = 3

/** who takes a step: whoever has one of its roles in a unit of the participant, or nearest to them */
export const takenBy = (
  stage: StageDraft,
  options: ItemOptions,
  listed: (names: readonly string[]) => string,
): string | null => {
  const named = options.roles
    .filter(({ id }) =>
      stage.kind === 'roleAt' ? stage.roleIds.includes(id) : id === stage.roleId,
    )
    .map(({ name }) => name)
  const [first] = named
  if (first === undefined) return null
  if (stage.kind === 'nearestRole') return m.question_stepNearest({ role: first })
  const level = options.orgTypes.find(({ id }) => id === stage.nodeTypeId)?.name
  if (level === undefined) return null
  const roles =
    named.length > ROLES
      ? m.question_rolesMany({ roles: listed(named.slice(0, 2)), count: named.length })
      : listed(named)
  return m.question_stepAt({ level, roles })
}
