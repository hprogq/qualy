import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import type { ListedCapability } from '../api.ts'
import * as m from '#messages'

/**
 * What an ability reads, and what comes of it: what it does once the person
 * using it agrees, or that it runs with nobody asking.
 */
export function AbilityFacts({
  ability: { data, operations = [], unattended },
  style,
}: {
  ability: Pick<ListedCapability, 'data' | 'operations' | 'unattended'>
  style: stylex.StyleXStyles
}) {
  const list = useList()
  const does = operations.map((x) =>
    x.always ? m.operation_always({ operation: x.label }) : x.label,
  )
  const lines = [
    m.ability_reads({ data: list(data) }),
    does.length > 0 && m.ability_does({ operations: list(does) }),
    unattended &&
      (unattended.basis === null
        ? m.ability_unattended()
        : m.ability_unattendedBasis({ basis: unattended.basis })),
  ]
  return lines.map(
    (line) =>
      line && (
        <span key={line} {...stylex.props(style)}>
          {line}
        </span>
      ),
  )
}
