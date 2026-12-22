import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import type { ListedCapability } from '../api.ts'
import * as m from '#messages'

/** What an ability reads, and what it does once the person using it agrees. */
export function AbilityFacts({
  ability: { data, operations = [] },
  style,
}: {
  ability: Pick<ListedCapability, 'data' | 'operations'>
  style: stylex.StyleXStyles
}) {
  const list = useList()
  const does = operations.map((x) =>
    x.always ? m.operation_always({ operation: x.label }) : x.label,
  )
  return (
    <>
      <span {...stylex.props(style)}>{m.ability_reads({ data: list(data) })}</span>
      {does.length > 0 && (
        <span {...stylex.props(style)}>{m.ability_does({ operations: list(does) })}</span>
      )}
    </>
  )
}
