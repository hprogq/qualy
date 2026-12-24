import * as stylex from '@stylexjs/stylex'
import { CheckIcon, EllipsisIcon, MinusIcon } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { personCard } from '@qualy/ui-contract'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { PersonCell } from '@qualy/ui/person'
import { Cell, Status, TableRow, Tag } from '@qualy/ui/screen'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { UiSlot } from '@qualy/web-runtime'
import * as m from '#messages'
import { BATCH_STAFF_CODES } from '../../permission-codes.ts'
import { type AccessSource, type AccessSubject, adjustableOf, grantsOf, whereOf } from './model.ts'
import { panelStyles } from './panel-styles.ts'
import { inCatalogOrder, permissionLabel } from './permissions.ts'

// One member of staff: what they may do here, and where each of it comes from.

const LAPSE_WORDS = {
  revoked: m.access_lapseRevoked,
  expired: m.access_lapseExpired,
  inapplicable: m.access_lapseInapplicable,
} as const

export const STANDING_WORDS = {
  active: m.access_standingActive,
  lapsed: m.access_standingLapsed,
  withheld: m.access_standingWithheld,
} as const

const styles = stylex.create({
  // ---- one person -----------------------------------------------------
  sources: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 8,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
  },
  // The role on a line of its own, and under it where it is held and - only
  // when it is not the rule - whose doing it was and why it grants nothing
  // any more. Side by side, the role kept its width and the unit gave up
  // all of its own: one class's appointment and the next class's read the
  // same.
  source: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 1 },
  role: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: 1.45,
    color: tokens.foreground,
  },
  roleSpent: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  // the marks follow the unit while they fit and drop under it when they do
  // not, so the unit only shortens against the column itself
  where: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 6,
    rowGap: 3,
    fontSize: 12,
    lineHeight: 1.5,
    color: tokens.mutedForeground,
  },
  unit: {
    minWidth: 'min(8em, 100%)',
    maxWidth: '100%',
    flexShrink: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  // not a name: said in a lighter voice than one
  unitUnnamed: { color: `color-mix(in oklab, ${tokens.mutedForeground} 70%, transparent)` },
  marks: { display: 'inline-flex', flexShrink: 0, alignItems: 'center', gap: 6 },
  // what somebody may do, as a line of words
  grants: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 2,
    fontSize: 12.5,
    lineHeight: 1.6,
    color: tokens.foreground,
  },
  grantOff: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  none: { fontSize: 12.5, color: tokens.mutedForeground },
  // ... and as a grid, one column per capability
  cellMark: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
    height: 20,
  },
  // Somebody who can do nothing here any more: still listed, a record to
  // clear rather than a colleague to find, and drawn as one. A box of its
  // own that gives way like the cell around it, or the name inside stops
  // shortening with an ellipsis and is cut off mid-character instead.
  idle: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    overflow: 'hidden',
    opacity: 0.62,
  },
  // a row carries a list of roles, not one word, so it takes the air a
  // floor alone would not give it
  roomy: { paddingBlock: 10 },
  // A person's roles, one line each, on the table's own columns: the role
  // in the roles column and what it gives here in the columns after it.
  // Each role has its own grid row, even when its scope wraps.
  perRole: {
    gridColumn: '2 / -2',
    display: 'grid',
    gridTemplateColumns: 'subgrid',
    alignItems: 'start',
    rowGap: 12,
    minWidth: 0,
  },
  cardRole: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 4,
  },
  acts: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
  },
  // on a card the name gives way, never the button beside it
  cardActs: { flexShrink: 0, whiteSpace: 'nowrap' },
  menuWhere: { marginInlineStart: 6, color: tokens.mutedForeground },
  // one person as a card of their own, where a row of columns is not a
  // shape a phone has
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    paddingInline: 16,
    paddingBlock: 14,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  cardHead: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 10 },
  cardWho: { display: 'flex', minWidth: 0, flexGrow: 1 },
  cardBlock: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 5 },
  cardLabel: { fontSize: 11.5, fontWeight: 500, color: tokens.mutedForeground },
})

export function SubjectRow({
  subject,
  shape,
  onAdjust,
  onRemove,
}: {
  subject: AccessSubject
  shape: 'matrix' | 'list' | 'cards'
  onAdjust: () => void
  onRemove: (source: AccessSource) => void
}) {
  const businessNo = useTerm(authTerms.businessNumber)
  const idle = subject.effective.length === 0
  // their own row, or nothing left to adjust: the server refuses the first
  // and the second would open onto an empty dialog
  const adjustable = subject.manageable && adjustableOf(subject).length > 0
  const removable = subject.sources.filter((source) => source.removable)

  // whoever owns people decides what a reader may learn about one; this
  // screen only knows the name it was going to print anyway
  const who = (
    <UiSlot
      token={personCard}
      context={{
        userId: subject.userId,
        displayName: subject.displayName,
        businessNo: subject.businessNo,
      }}
      fallback={
        <PersonCell
          name={subject.displayName}
          secondary={subject.businessNo ?? m.roster_noBusinessNo({ businessNo })}
        />
      }
    />
  )

  // what they may do, as words: the ones in force, then the ones this round
  // turned off, struck through - a shorter line looks like nothing happened
  const wordsOf = (inForceCodes: readonly string[], turnedOffCodes: readonly string[]) => {
    const inForce = inCatalogOrder(inForceCodes)
    const turnedOff = inCatalogOrder(turnedOffCodes)
    return inForce.length === 0 && turnedOff.length === 0 ? (
      <span {...stylex.props(styles.none)} data-testid="access-none">
        {m.access_noPermission()}
      </span>
    ) : (
      <span {...stylex.props(styles.grants)}>
        {inForce.map((code) => (
          <span key={code} data-testid="access-grant" data-permission={code} data-state="granted">
            {permissionLabel(code)()}
          </span>
        ))}
        {turnedOff.map((code) => (
          <span
            key={code}
            data-testid="access-grant"
            data-permission={code}
            data-state="withheld"
            title={m.access_withheldMark()}
            {...stylex.props(styles.grantOff)}
          >
            <span aria-hidden>{permissionLabel(code)()}</span>
            <VisuallyHidden>
              {m.access_permissionWithheld({ name: permissionLabel(code)() })}
            </VisuallyHidden>
          </span>
        ))}
        {inForce.length === 0 && (
          <span {...stylex.props(styles.none)} data-testid="access-none">
            {m.access_noPermission()}
          </span>
        )}
      </span>
    )
  }

  // Role by role: somebody holding three roles is three lines, each with
  // what that role gives here. One line for all of them said what the person
  // may do but not which appointment it rests on - and the appointment is
  // what gets adjusted, synced or taken back.
  const perRole = subject.sources.map((source) => ({
    source,
    ...grantsOf(source, subject.denied),
  }))

  const acts = (
    <span {...stylex.props(styles.acts, shape === 'cards' && styles.cardActs)}>
      {adjustable && (
        <Button size="sm" variant={shape === 'cards' ? 'outline' : 'ghost'} onClick={onAdjust}>
          {m.access_adjust()}
        </Button>
      )}
      {/* Taking back what this round handed out, one appointment at a time,
          a press further in than the facts: a cross beside a role name was
          a press away from reading it */}
      {removable.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost"
              data-testid="access-actions"
              aria-label={m.access_rowActions({ name: subject.displayName })}
            >
              <EllipsisIcon aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {removable.map((source) => (
              <DropdownMenuItem
                key={source.sourceId}
                variant="destructive"
                data-testid="access-remove"
                data-source={source.sourceId}
                onSelect={() => onRemove(source)}
              >
                {m.access_removeSource({ role: source.roleName })}
                <span {...stylex.props(styles.menuWhere)}>
                  <Where source={source} />
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </span>
  )

  const dim = (node: ReactNode) =>
    idle ? <span {...stylex.props(styles.idle)}>{node}</span> : node
  const facts = {
    'data-testid': 'access-subject',
    'data-user': subject.userId,
    'data-idle': idle,
    'data-adjustable': adjustable,
  }

  // Narrow, what somebody holds is not a row of a table. It is who they are,
  // then each role with what it grants here under it - a list, not a value.
  if (shape === 'cards') {
    return (
      <div {...stylex.props(styles.card)} {...facts}>
        <div {...stylex.props(styles.cardHead)}>
          <span {...stylex.props(styles.cardWho)}>{dim(who)}</span>
          {acts}
        </div>
        <div {...stylex.props(styles.cardBlock)}>
          <span {...stylex.props(styles.cardLabel)}>{m.access_columnRoles()}</span>
          <ul {...stylex.props(styles.sources)}>
            {perRole.map(({ source, inForce, turnedOff }) => (
              <li key={source.sourceId} {...stylex.props(styles.cardRole)}>
                <SourceLine source={source} element="div" />
                {dim(wordsOf(inForce, turnedOff))}
              </li>
            ))}
          </ul>
        </div>
      </div>
    )
  }

  if (shape === 'matrix') {
    return (
      <TableRow xstyle={styles.roomy} {...facts}>
        <Cell lead>{dim(who)}</Cell>
        <div {...stylex.props(styles.perRole)}>
          {perRole.map(({ source, inForce, turnedOff }) => (
            <Fragment key={source.sourceId}>
              <SourceLine source={source} element="div" />
              {BATCH_STAFF_CODES.map((code) => {
                const state = inForce.includes(code)
                  ? 'granted'
                  : turnedOff.includes(code)
                    ? 'withheld'
                    : 'none'
                return (
                  <span
                    key={code}
                    data-testid="access-grant"
                    data-source={source.sourceId}
                    data-permission={code}
                    data-state={state}
                    {...(state === 'withheld' ? { title: m.access_withheldMark() } : {})}
                    {...stylex.props(styles.cellMark)}
                  >
                    {state === 'granted' && (
                      <CheckIcon aria-hidden {...stylex.props(panelStyles.granted)} />
                    )}
                    {state === 'withheld' && (
                      <MinusIcon aria-hidden {...stylex.props(panelStyles.withheld)} />
                    )}
                    {state !== 'none' && (
                      <VisuallyHidden>
                        {state === 'withheld'
                          ? m.access_permissionWithheld({
                              name: permissionLabel(code)(),
                            })
                          : permissionLabel(code)()}
                      </VisuallyHidden>
                    )}
                  </span>
                )
              })}
            </Fragment>
          ))}
        </div>
        {acts}
      </TableRow>
    )
  }

  return (
    <TableRow xstyle={styles.roomy} {...facts}>
      <Cell lead>{dim(who)}</Cell>
      <div {...stylex.props(styles.perRole)}>
        {perRole.map(({ source, inForce, turnedOff }) => (
          <Fragment key={source.sourceId}>
            <SourceLine source={source} element="div" />
            {dim(wordsOf(inForce, turnedOff))}
          </Fragment>
        ))}
      </div>
      {acts}
    </TableRow>
  )
}

/**
 * One role this person holds or held, and where.
 *
 * The organization's appointment is the rule and says nothing about itself;
 * one this round made on its own is marked, and one that grants nothing any
 * more says why - withdrawn, run out, or no longer one this round can take.
 */
function SourceLine({
  source,
  element: Element = 'li',
}: {
  source: AccessSource
  /** `li` in a list of roles; a `div` where the role heads a line of the table */
  element?: 'li' | 'div'
}) {
  const role = source.roleName === '' ? m.access_roleUnknown() : source.roleName
  const where = whereOf(source)
  return (
    <Element
      data-testid="access-source"
      data-source={source.sourceId}
      data-origin={source.origin}
      data-active={source.active}
      data-lapse={source.lapse ?? ''}
      data-where={where.kind}
      {...stylex.props(styles.source)}
    >
      <span {...stylex.props(styles.role, !source.active && styles.roleSpent)} title={role}>
        {role}
      </span>
      <span {...stylex.props(styles.where)}>
        <span
          data-testid="access-source-unit"
          title={where.kind === 'unit' ? where.name : undefined}
          {...stylex.props(styles.unit, where.kind !== 'unit' && styles.unitUnnamed)}
        >
          <Where source={source} />
        </span>
        {(source.origin === 'explicit' || source.lapse !== null) && (
          <span {...stylex.props(styles.marks)}>
            {source.origin === 'explicit' && <Tag outline>{m.access_originExplicit()}</Tag>}
            {source.lapse !== null && <Status tone="warn">{LAPSE_WORDS[source.lapse]()}</Status>}
          </span>
        )}
      </span>
    </Element>
  )
}

/** where a source is held, in words */
function Where({ source }: { source: AccessSource }) {
  const where = whereOf(source)
  return where.kind === 'unit'
    ? where.name
    : (where.kind === 'everywhere' ? m.access_unitEverywhere : m.access_unitBeyond)()
}
