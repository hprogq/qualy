import type { BatchDto } from '../phase/model.ts'

/**
 * Which of the reader's standings in a batch a screen of it is for. The
 * records page says its own no to a reader who may not record, with what to
 * do about it, so it is not one of these.
 */
export type BatchStanding = 'personal' | 'review' | 'manage' | 'results' | 'claims' | 'statistics'

/** whether the server's projection of the reader in this batch includes a standing */
export const holdsStanding = (
  capabilities: BatchDto['capabilities'],
  standing: BatchStanding,
): boolean => {
  // whoever runs the round, views all claims or re-determines reads every
  // claim it covers with no task in hand (ruling of 2026-09-29; ruling #33)
  const whole = capabilities.manage || capabilities.readAll || capabilities.redetermine
  if (standing === 'claims') return whole
  // the round's figures are for whoever runs it, and whoever was given them
  if (standing === 'statistics') return capabilities.manage || capabilities.statistics
  // recording reads the accounts beside them, and none of the claims
  // (assessment-design §30 #12)
  return standing === 'results' ? whole || capabilities.record : capabilities[standing]
}

/** Capability tokens the workspace navigation can use for this batch. */
export const batchWorkspaceCapabilities = (capabilities: BatchDto['capabilities']): string[] =>
  [
    capabilities.personal && 'assessment/personal',
    capabilities.review && 'assessment/review',
    capabilities.record && 'assessment/record',
    capabilities.manage && 'assessment/manage',
    holdsStanding(capabilities, 'results') && 'assessment/results',
    holdsStanding(capabilities, 'claims') && 'assessment/claims',
    holdsStanding(capabilities, 'statistics') && 'assessment/statistics',
  ].filter((token): token is string => token !== false)
