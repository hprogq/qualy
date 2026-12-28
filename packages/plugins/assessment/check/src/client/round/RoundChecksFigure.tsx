'use client'
import type { RoundSettingFigureContext } from '@qualy/plugin-assessment/surfaces'
import { usePolicy } from './use-policy.ts'
import * as m from '#messages'

export default function RoundChecksFigure({ context }: { context: RoundSettingFigureContext }) {
  const policy = usePolicy(context.batch.id).data
  return policy === undefined ? null : policy.enabled ? m.round_on() : m.round_off()
}
