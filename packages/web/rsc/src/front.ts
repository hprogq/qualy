import {
  applicationFigure,
  type NamespacedId,
  type NavigationBadgeContext,
  navigationGroups,
  primaryNavigation,
  type ResolvedNavigationGroup,
  type ResolvedNavigationItem,
} from '@qualy/ui-contract'
import { frameAnswers } from './queries.ts'
import type { SurfacePrefetch } from './request.ts'

/**
 * What the front page of an application reads first (`ApplicationFront`): how it
 * stands with everything filed under it, asked of whoever owns each.
 */
export const frontPrefetch =
  (application: NamespacedId): SurfacePrefetch =>
  async ({ manifest }) => {
    const groups = (manifest.collections[navigationGroups.key] ??
      []) as readonly ResolvedNavigationGroup[]
    const entries = (manifest.collections[primaryNavigation.key] ??
      []) as readonly ResolvedNavigationItem[]
    const filed = new Set<string | undefined>(
      groups
        .filter(({ id, parent }) => id === application || parent === application)
        .map(({ id }) => id),
    )
    const contexts = entries
      .filter(({ group }) => group !== undefined && filed.has(group))
      .map(({ id }) => ({ navigationId: id }))
    return {
      slotReferences: (manifest.slots[applicationFigure.key] ?? []).map(({ id }) => ({
        kind: 'slot',
        slot: applicationFigure.key,
        id,
        contexts,
      })),
    }
  }

/** a read that says how it stands with a section, with the key it is held under */
export type FigureRead = Parameters<typeof frameAnswers>[0][number]

/**
 * What the figures of a plugin read first (`applicationFigure`), by the entry each
 * stands beside: a section that is not listed for this reader is not read of.
 */
export const figuresPrefetch =
  (reads: Readonly<Record<string, () => FigureRead>>): SurfacePrefetch =>
  ({ contexts = [] }) =>
    frameAnswers(
      contexts.flatMap((context) => {
        const read = reads[(context as NavigationBadgeContext).navigationId]
        return read === undefined ? [] : [read()]
      }),
    )
