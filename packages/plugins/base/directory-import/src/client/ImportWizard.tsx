import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import * as m from '#messages'
import { type FlowAction, FlowFrame } from './flow.tsx'
import { DoneStep } from './wizard/DoneStep.tsx'
import { FileStep } from './wizard/FileStep.tsx'
import { MappingStep } from './wizard/MappingStep.tsx'
import { PreviewStep } from './wizard/PreviewStep.tsx'
import { SheetStep } from './wizard/SheetStep.tsx'
import { wizardStyles } from './wizard/styles.ts'
import { useImport } from './wizard/use-import.ts'

// People from a spreadsheet, in five short steps: the file, the sheet, the
// columns, what the check found, and the record it became. The server does
// every reading of the file; this screen collects choices and shows answers.

const styles = stylex.create({
  /** the same three lines, pinned over a phone's buttons */
  pinned: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 5,
    paddingInline: 12,
    paddingBlock: 10,
    borderRadius: 11,
    backgroundColor: tokens.surfaceInset,
  },
  pinnedLabel: {
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: '0.04em',
    color: tokens.mutedForeground,
  },
  pinnedPath: { fontSize: 12.5, lineHeight: 1.5, wordBreak: 'break-word' },
})

const PHONE = 768

/**
 * The five steps of one import, in the frame that holds them.
 *
 * It reports the record it made rather than navigating to it: where a record
 * opens is the roster's say, not this errand's.
 */
export function ImportWizard({
  open,
  anchorNodeId,
  onClose,
  onOpenRecord,
}: {
  open: boolean
  /** the unit the reader was looking at, offered as where the import hangs */
  anchorNodeId: string | null
  onClose: () => void
  onOpenRecord: (importId: string) => void
}) {
  const phone = useIsBelow(PHONE)
  const errand = useImport(anchorNodeId)
  const { at, goTo, uploaded, table, preview, done } = errand
  const errors = preview?.users.errors ?? 0

  const onward = (
    over: Omit<FlowAction, 'key' | 'lead'> & { readonly key?: string },
  ): FlowAction => ({
    key: 'next',
    ...over,
    lead: true,
  })
  /** what the foot of the frame offers, step by step; a thumb finds every way on there */
  const actions = (): FlowAction[] => {
    switch (at) {
      case 0:
        return [onward({ label: m.step_next(), onClick: () => goTo(1), disabled: true })]
      case 1:
        return [
          onward({
            label: m.step_next(),
            onClick: () => goTo(2),
            disabled: table === undefined || errand.headers.length === 0,
          }),
        ]
      case 2:
        return [
          onward({
            key: 'check',
            label: (errand.checking ? m.mapping_checking : m.mapping_check)(),
            onClick: errand.check,
            disabled: !errand.mappingReady,
            pending: errand.checking,
          }),
        ]
      case 3:
        return [
          ...(phone
            ? [
                {
                  key: 'replace',
                  label: m.upload_replace(),
                  onClick: errand.restart,
                  variant: 'outline' as const,
                },
              ]
            : []),
          onward({
            key: 'commit',
            label: errand.committing
              ? m.preview_committing()
              : m.preview_commitCount({ count: preview?.rowCount ?? 0 }),
            onClick: errand.commit,
            disabled: errors > 0,
            pending: errand.committing,
          }),
        ]
      default:
        return [
          ...(phone
            ? [
                {
                  key: 'record',
                  label: m.done_openRecord(),
                  onClick: () => done !== null && onOpenRecord(done.importId),
                  variant: 'outline' as const,
                },
                {
                  key: 'again',
                  label: m.done_another(),
                  onClick: errand.restart,
                  variant: 'outline' as const,
                },
              ]
            : []),
          onward({ key: 'finish', label: m.step_finish(), onClick: onClose }),
        ]
    }
  }

  return (
    <FlowFrame
      open={open}
      testId="import-wizard"
      title={m.import_title()}
      subtitle={
        uploaded === null
          ? m.import_hint()
          : [uploaded.filename, table?.sheet, m.inspect_rowCount({ count: table?.rowCount ?? 0 })]
              .filter((part) => part !== undefined && part !== '')
              .join('　')
      }
      steps={[m.step_upload, m.step_sheet, m.step_mapping, m.step_preview, m.step_done].map(
        (step) => step(),
      )}
      step={at}
      cancelLabel={m.dialog_cancel()}
      closeLabel={m.record_close()}
      actions={actions()}
      note={
        at === 0
          ? m.upload_scope({ path: errand.anchorLabel })
          : at === 3 && errors > 0
            ? m.preview_issuesHint()
            : null
      }
      {...(at === 4 ? {} : { onClose })}
      {...(at > 0 && at < 4 ? { onBack: () => goTo(at - 1), backLabel: m.step_back() } : {})}
      {...(at < 4 ? { onStep: (index: number) => index < at && goTo(index) } : {})}
      {...(phone && at === 2
        ? {
            pinned: (
              <div {...stylex.props(styles.pinned)} data-testid="import-example">
                <span {...stylex.props(styles.pinnedLabel)}>{m.mapping_example()}</span>
                <span {...stylex.props(styles.pinnedPath)}>{errand.exampleLine}</span>
              </div>
            ),
          }
        : {})}
    >
      <div {...stylex.props(wizardStyles.fills)} data-testid="import-body" data-step={at}>
        {at === 0 && <FileStep errand={errand} phone={phone} />}
        {at === 1 && uploaded !== null && <SheetStep errand={errand} uploaded={uploaded} />}
        {at === 2 && <MappingStep errand={errand} phone={phone} />}
        {at === 3 && preview !== null && (
          <PreviewStep errand={errand} preview={preview} phone={phone} />
        )}
        {at === 4 && done !== null && (
          <DoneStep errand={errand} done={done} phone={phone} onOpenRecord={onOpenRecord} />
        )}
      </div>
    </FlowFrame>
  )
}
