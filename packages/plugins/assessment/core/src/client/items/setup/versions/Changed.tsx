import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { UiSlot } from '@qualy/web-runtime'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type QuestionChange, questionBasisSlot } from '../../../../surfaces.ts'
import type { Change } from '../../editor/compare.ts'
import { LEAVES, leafName, type SetupPart } from '../parts.ts'
import type { Setup } from '../setup.ts'
import { setupPage } from '../shape.stylex.ts'
import type { Compared } from './use-versions.ts'
import * as m from '#messages'

// What is different between two compositions of a question, page by page: the
// setting, what it said and what it says.

const styles = stylex.create({
  part: {
    display: 'grid',
    gridTemplateColumns: {
      default: '120px minmax(0, 1fr)',
      [setupPage.single]: 'minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    marginBlockStart: 22,
    paddingBlockStart: 18,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  name: {
    margin: 0,
    marginBlockEnd: { default: 0, [setupPage.single]: 6, [breakpoints.phone]: 8 },
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: '24px',
    fontWeight: 600,
  },
  rows: { margin: 0, padding: 0, listStyle: 'none' },
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 240px) minmax(0, 1fr)',
      // the setting over what it said and says, where there is little room for both
      [setupPage.single]: 'minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 24,
    paddingBlockEnd: { default: 12, ':last-child': 0 },
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '24px', [breakpoints.phone]: '26px' },
  },
  what: { color: tokens.mutedForeground, overflowWrap: 'anywhere' },
  says: { minWidth: 0, whiteSpace: 'pre-line', overflowWrap: 'anywhere' },
  tag: {
    display: 'inline-block',
    marginInlineEnd: 9,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  come: {
    color: tokens.successForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.success} 13%, transparent)`,
  },
  gone: {
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 30%, transparent)`,
  },
  arrow: {
    display: 'inline-block',
    width: 13,
    height: 13,
    marginInline: 9,
    verticalAlign: '-1.5px',
    color: tokens.mutedForeground,
  },
  // a rule or a note may run to a page: enough of it to know it by
  long: {
    display: '-webkit-box',
    overflow: 'hidden',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 8,
  },
})

/** longer than this it is one paragraph and another, rather than one word for another */
const LONG = 60

function ChangeRow({ change: { kind, name, from, to } }: { change: QuestionChange }) {
  const long = (from?.length ?? 0) > LONG || (to?.length ?? 0) > LONG
  return (
    <li data-testid="change" data-kind={kind} {...stylex.props(styles.row)}>
      <span {...stylex.props(styles.what)}>{name}</span>
      <span {...stylex.props(styles.says)}>
        {kind === 'added' && (
          <span {...stylex.props(styles.tag, styles.come)}>{m.items_changeAdded()}</span>
        )}
        {kind === 'removed' && <span {...stylex.props(styles.tag)}>{m.items_changeRemoved()}</span>}
        {from !== undefined && (
          <del {...stylex.props(styles.gone, long && styles.long)}>{from}</del>
        )}
        {from !== undefined && to !== undefined && !long && (
          <ArrowRightIcon aria-hidden {...stylex.props(styles.arrow)} />
        )}
        {to !== undefined && <span {...stylex.props(long && styles.long)}>{to}</span>}
        {kind === 'changed' && from === undefined && to === undefined && m.versions_touched()}
      </span>
    </li>
  )
}

function Part({ part, children }: { part: SetupPart; children: ReactNode }) {
  return (
    <section
      data-testid="changed-part"
      data-enters=""
      data-part={part}
      {...stylex.props(styles.part)}
    >
      <h3 {...stylex.props(styles.name)}>{leafName(part)}</h3>
      <ul {...stylex.props(styles.rows)}>{children}</ul>
    </section>
  )
}

const rowsOf = (changes: readonly QuestionChange[]) =>
  changes.map((change, at) => <ChangeRow key={`${change.name} ${String(at)}`} change={change} />)

/** the pages something of it is set on, in their order */
export const PARTS: readonly SetupPart[] = LEAVES.flatMap(({ leaf }) =>
  leaf === 'versions' ? [] : [leaf],
)

/**
 * What of it others keep, told apart by whoever keeps it: `draw` is given
 * what each of them has to say, which may be nothing.
 */
export function KeptChanges({
  setup: { work, question },
  compared: { was, now },
  draw,
}: {
  setup: Setup
  compared: Compared
  draw: (changes: readonly QuestionChange[]) => ReactNode
}) {
  const { item } = question
  return (
    <UiSlot
      token={questionBasisSlot}
      context={{
        batchId: work.batchId,
        item: item === null ? null : { id: item.id, title: item.title },
        parts: question.parts,
        shown: { kind: 'changes', was, now, draw },
      }}
    />
  )
}

export function Changed({ setup, compared }: { setup: Setup; compared: Compared }) {
  const of = (part: SetupPart): readonly Change[] =>
    compared.changes.filter((one) => one.part === part)
  const basis = of('basis')
  return (
    <>
      {PARTS.map(
        (part) =>
          part !== 'basis' &&
          of(part).length > 0 && (
            <Part key={part} part={part}>
              {rowsOf(of(part))}
            </Part>
          ),
      )}
      {basis.length > 0 ? (
        <Part part="basis">
          {rowsOf(basis)}
          <KeptChanges setup={setup} compared={compared} draw={rowsOf} />
        </Part>
      ) : (
        <KeptChanges
          setup={setup}
          compared={compared}
          draw={(changes) => changes.length > 0 && <Part part="basis">{rowsOf(changes)}</Part>}
        />
      )}
    </>
  )
}

/** the pages something was changed on, by their names, in a line */
export function ChangedNames({ setup, compared }: { setup: Setup; compared: Compared }) {
  const parts = PARTS.filter((part) => compared.changes.some((one) => one.part === part))
  return (
    <>
      {parts.map((part) => leafName(part)).join(m.items_listSeparator())}
      {!parts.includes('basis') && (
        <KeptChanges
          setup={setup}
          compared={compared}
          draw={(changes) =>
            changes.length > 0 &&
            `${parts.length > 0 ? m.items_listSeparator() : ''}${leafName('basis')}`
          }
        />
      )}
    </>
  )
}
