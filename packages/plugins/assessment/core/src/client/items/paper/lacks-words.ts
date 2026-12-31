import type { VacantStep } from './dto.ts'
import type { PaperWork } from './use-paper.ts'
import * as m from '#messages'

/** what a unit of that level lacks, in words: "12 classes without a class monitor" */
export const lacksWords = (
  work: PaperWork,
  step: Pick<VacantStep, 'nodeTypeId' | 'roleIds'>,
  listed: (names: readonly string[]) => string,
) => {
  const { orgTypes = [], roles = [] } = work.options ?? {}
  return {
    level: orgTypes.find(({ id }) => id === step.nodeTypeId)?.name ?? m.paper_units(),
    roles: listed(roles.filter(({ id }) => step.roleIds.includes(id)).map(({ name }) => name)),
  }
}
