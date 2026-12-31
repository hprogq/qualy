import type { ItemOptions } from '../../options.ts'
import type { StageDraft } from '../../editor/draft/shape.ts'
import * as m from '#messages'

export type Chain = StageDraft['chain']

/** a step with nothing in it yet */
export const isBlank = (step: StageDraft): boolean =>
  step.label.trim() === '' &&
  step.kind === 'roleAt' &&
  step.nodeTypeId === '' &&
  step.roleIds.length === 0 &&
  step.participation === 'any'

/** where somebody is looked for who takes the step, and by which roles; null where that is not said yet */
export const askedOf = (
  step: StageDraft,
  options: ItemOptions,
): { readonly where: string; readonly roles: readonly string[] } | null => {
  const ids = step.kind === 'roleAt' ? step.roleIds : [step.roleId]
  const roles = options.roles.filter(({ id }) => ids.includes(id)).map(({ name }) => name)
  if (roles.length === 0) return null
  if (step.kind === 'nearestRole') return { where: m.setup_stepNearest(), roles }
  const level = options.orgTypes.find(({ id }) => id === step.nodeTypeId)?.name
  return level === undefined ? null : { where: m.setup_stepWhere({ level }), roles }
}

export const stepNamed = ({ label }: StageDraft): string =>
  label.trim() === '' ? m.items_stageUnnamed() : label.trim()
