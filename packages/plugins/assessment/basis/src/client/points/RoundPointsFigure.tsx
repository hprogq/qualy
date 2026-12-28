'use client'
import type { RoundSettingFigureContext } from '@qualy/plugin-assessment/surfaces'
import { usePointLists } from './use-points.ts'
import * as m from '#messages'

export default function RoundPointsFigure({ context }: { context: RoundSettingFigureContext }) {
  const many = usePointLists(context.batch.id).data?.round.points.length
  return many === undefined ? null : m.points_count({ count: many })
}
