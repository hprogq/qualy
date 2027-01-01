import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PencilIcon, Trash2Icon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Switch } from '@qualy/ui/switch'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ReasonName } from './ReasonName.tsx'
import { type ReasonAct, type ReasonRowDto, useReasons } from './use-reasons.ts'
import * as m from '#messages'

// The reasons of one act: what each is, how often it was given, and whether a
// reviewer is offered it.
//
// The words of a reason somebody used are part of what was said to a person,
// so they are not changed any more; it can only stop being offered.

const COLUMNS = 'minmax(0, 1fr) 88px 96px 84px 96px'

const styles = stylex.create({
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 2,
    display: { default: 'grid', [breakpoints.phone]: 'none' },
    gridTemplateColumns: COLUMNS,
    columnGap: 14,
    alignItems: 'center',
    minHeight: 40,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    backgroundColor: tokens.surface,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  end: { textAlign: 'end' },
  row: {
    display: { default: 'grid', [breakpoints.phone]: 'flex' },
    gridTemplateColumns: COLUMNS,
    columnGap: { default: 14, [breakpoints.phone]: 4 },
    alignItems: 'center',
    minHeight: { default: 46, [breakpoints.phone]: 62 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
  },
  named: {
    display: 'block',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  name: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  off: { color: tokens.mutedForeground, fontWeight: 400 },
  // what the columns say at a desk, said under the name on a phone
  under: {
    display: { default: 'none', [breakpoints.phone]: 'flex' },
    gap: 10,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  column: { display: { default: 'block', [breakpoints.phone]: 'none' } },
  quiet: { color: tokens.mutedForeground },
  used: { textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
  tools: { display: 'flex', justifyContent: 'flex-end' },
  tool: {
    width: { default: 32, [breakpoints.phone]: 44 },
    height: { default: 32, [breakpoints.phone]: 44 },
    color: tokens.surfaceMutedForeground,
  },
  glyph: { width: 15, height: 15 },
  last: {
    display: 'flex',
    flexShrink: 0,
    justifyContent: 'flex-end',
    // the switch keeps room around itself for a thumb; the edge is the track's
    marginInlineEnd: -7,
  },
  fixed: {
    marginInlineEnd: 7,
    fontSize: 13,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  foot: {
    marginBlockStart: 12,
    marginBlockEnd: 0,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
})

const KIND = {
  preset: m.settings_reasonPreset,
  custom: m.settings_reasonCustom,
  system: m.settings_reasonSystem,
} as const satisfies Record<ReasonRowDto['kind'], unknown>

export function ReasonsPanel({
  batchId,
  act,
  rows,
  editable,
}: {
  batchId: string
  act: ReasonAct
  rows: readonly ReasonRowDto[]
  editable: boolean
}) {
  const { turn, remove } = useReasons(batchId)
  const [leaving, setLeaving] = useState<ReasonRowDto | null>(null)
  // a switch stands where it was put while the answer is on its way
  const turning = turn.isPending ? turn.variables : undefined
  return (
    <>
      <div
        role="table"
        aria-label={act === 'reject' ? m.settings_rejectReasons() : m.settings_escalateReasons()}
      >
        <div role="row" {...stylex.props(styles.head)}>
          <span role="columnheader">{m.settings_reasonName()}</span>
          <span role="columnheader">{m.settings_reasonKind()}</span>
          <span role="columnheader" {...stylex.props(styles.end)}>
            {m.settings_reasonUsed()}
          </span>
          <span role="columnheader" aria-label={m.settings_reasonTools()} />
          <span role="columnheader" {...stylex.props(styles.end)}>
            {m.settings_reasonEnabled()}
          </span>
        </div>
        {rows.map((row) => {
          const on = turning?.reasonId === row.id ? turning.enabled : row.enabled
          const used =
            row.used > 0 ? m.settings_reasonTimes({ count: row.used }) : m.settings_reasonUnused()
          const own = editable && row.kind === 'custom' && row.used === 0
          return (
            <div
              key={row.id}
              role="row"
              data-reason={row.id}
              data-kind={row.kind}
              data-enabled={on}
              {...stylex.props(styles.row)}
            >
              <span role="cell" {...stylex.props(styles.named)}>
                <span title={row.label} {...stylex.props(styles.name, !on && styles.off)}>
                  {row.label}
                </span>
                <span {...stylex.props(styles.under)}>
                  <span>{KIND[row.kind]()}</span>
                  <span>{used}</span>
                </span>
              </span>
              <span role="cell" {...stylex.props(styles.column, styles.quiet)}>
                {KIND[row.kind]()}
              </span>
              <span
                role="cell"
                {...stylex.props(styles.column, styles.used, row.used === 0 && styles.quiet)}
              >
                {used}
              </span>
              <span role="cell" {...stylex.props(styles.tools)}>
                {own && (
                  <>
                    <ReasonName batchId={batchId} act={act} rows={rows} renamed={row}>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={m.settings_reasonRenameOf({ name: row.label })}
                        title={m.settings_reasonRename()}
                        className={stylex.props(styles.tool).className}
                      >
                        <PencilIcon className={stylex.props(styles.glyph).className} />
                      </Button>
                    </ReasonName>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={m.settings_reasonRemoveOf({ name: row.label })}
                      title={m.settings_reasonRemove()}
                      onClick={() => setLeaving(row)}
                      className={stylex.props(styles.tool).className}
                    >
                      <Trash2Icon className={stylex.props(styles.glyph).className} />
                    </Button>
                  </>
                )}
              </span>
              <span role="cell" {...stylex.props(styles.last)}>
                {row.fixed || !editable ? (
                  <span {...stylex.props(styles.fixed)}>
                    {row.kind === 'system'
                      ? m.settings_reasonBySystem()
                      : row.fixed
                        ? m.settings_reasonAlways()
                        : on
                          ? m.settings_reasonOn()
                          : m.settings_reasonOff()}
                  </span>
                ) : (
                  <Switch
                    checked={on}
                    aria-label={m.settings_reasonSwitch({ name: row.label })}
                    onCheckedChange={(enabled) => turn.mutate({ reasonId: row.id, enabled })}
                  />
                )}
              </span>
            </div>
          )
        })}
      </div>
      <p {...stylex.props(styles.foot)}>{m.settings_reasonFoot()}</p>
      <ConfirmDialog
        open={leaving !== null}
        title={m.settings_reasonRemoveTitle({ act })}
        description={leaving === null ? '' : m.settings_reasonRemoveBody({ name: leaving.label })}
        confirmLabel={m.settings_reasonRemove()}
        cancelLabel={commonMessages.action_cancel()}
        pending={remove.isPending}
        tone="destructive"
        onConfirm={() => {
          if (leaving === null) return
          remove.mutate(leaving.id, { onSettled: () => setLeaving(null) })
        }}
        onCancel={() => setLeaving(null)}
      />
    </>
  )
}
