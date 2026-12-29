import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
  round: {
    margin: 0,
    paddingBlock: '16px 6px',
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
  },
  one: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) auto minmax(84px, auto)',
    alignItems: 'center',
    columnGap: 16,
    minHeight: 46,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '22px',
  },
  name: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  quiet: { fontSize: 13, color: tokens.mutedForeground, whiteSpace: 'nowrap' },
})

export interface Use {
  readonly batchId: string
  readonly batchName: string
  readonly itemId: string
  readonly itemTitle: string
  /** the edition it refers to */
  readonly number: number
}

/** questions that refer to something of the library, under the round each is in */
export function UsesList<One extends Use>({
  uses,
  says,
  edition = ({ number }) => m.version_name({ number }),
}: {
  readonly uses: readonly One[]
  /** what the edition it refers to is called */
  readonly edition?: (use: One) => string
  /** what of it the question refers to */
  readonly says?: (use: One) => string
}) {
  const rounds = [...new Map(uses.map((use) => [use.batchId, use.batchName]))]
  return rounds.map(([batchId, batchName]) => (
    <section key={batchId}>
      <h3 {...stylex.props(styles.round)}>{batchName}</h3>
      <ul {...stylex.props(styles.list)}>
        {uses
          .filter((use) => use.batchId === batchId)
          .map((use) => (
            <li key={use.itemId} data-testid="use" {...stylex.props(styles.one)}>
              <span title={use.itemTitle} {...stylex.props(styles.name)}>
                {use.itemTitle}
              </span>
              <span {...stylex.props(styles.quiet)}>{says?.(use)}</span>
              <span title={edition(use)} {...stylex.props(styles.quiet, styles.name)}>
                {edition(use)}
              </span>
            </li>
          ))}
      </ul>
    </section>
  ))
}
