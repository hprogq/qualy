import { useList, useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { type ChoiceSchema } from '@qualy/value-schema'
import { ConfirmDialog } from '@qualy/ui/admin'
import { useLingering } from '@qualy/ui/use-lingering'

import { StageSheet } from '../StageSheet.tsx'
import { AddFieldDialog } from './AddFieldDialog.tsx'
import { ChoiceMappingDialog } from './ChoiceMappingDialog.tsx'
import { FieldSheet } from './FieldSheet.tsx'
import { RecognitionSheet } from './RecognitionSheet.tsx'
import { admittedSchemaOf, fieldSchemaOf, parameterTitle } from './draft/schema.ts'
import { type FieldDraft, linkOf, recognitionRows } from './draft/shape.ts'
import { stagesOn } from './draft/writing.ts'
import type { EditorArea } from './draft/problem.ts'
import { type Ask, type Question } from './use-question.ts'
import { boundsWords } from './words.ts'
import * as m from '#messages'

// Everything that opens over the form of one question: the panels its rows
// open into, and what is asked before a change that takes more than itself
// with it.
//
// Each is kept mounted while it shuts, drawing what it was showing, or it
// would vanish rather than close.

/**
 * The route's own line for a step just added, once the panel has let go.
 * The panel hands the focus back to whatever opened it - here the place the
 * step was put, which the step now fills.
 */
const focusStepSoon = (key: string) =>
  window.setTimeout(() => {
    document.querySelector<HTMLElement>(`[data-stage-key="${CSS.escape(key)}"]`)?.focus()
  }, 260)

export function QuestionSheets({
  question,
  materialRange,
  onGo,
}: {
  question: Question
  /** the round's own dates, which bound what a date field may be asked */
  materialRange: { start: string; end: string }
  /** bring one part of the form into view */
  onGo: (area: EditorArea) => void
}) {
  const { draft, contract, sheet, ask, standing, options, batchId } = question
  const shown = useLingering(sheet)
  const asked = useLingering(ask)
  const close = () => question.setSheet(null)
  return (
    <>
      {shown?.kind === 'recognition' && (
        <RecognitionSheet
          open={sheet?.kind === 'recognition'}
          draft={draft}
          contract={contract}
          handle={shown.handle}
          siblings={recognitionRows(draft, contract).map((row) => row.handle)}
          standing={standing}
          onPatch={(next) => question.patchRecognition(shown.handle, next)}
          onRefinement={(next) => question.setRefinement(shown.handle, next)}
          onPage={(handle) => question.setSheet({ kind: 'recognition', handle })}
          onClose={close}
        />
      )}
      {shown?.kind === 'field' && (
        <FieldSheet
          open={sheet?.kind === 'field'}
          draft={draft}
          contract={contract}
          fieldKey={shown.key}
          materialRange={materialRange}
          storedOptionIds={question.storedOptionIds}
          standing={standing}
          onChange={(next) => question.patchField(shown.key, next)}
          onRetype={(type) => question.retypeField(shown.key, type)}
          onRecognition={question.patchRecognition}
          onRefinement={question.setRefinement}
          onDisableOption={(optionId) =>
            question.setAsk({ kind: 'disable-option', key: shown.key, optionId })
          }
          onDelete={() => question.setAsk({ kind: 'delete-field', key: shown.key })}
          onGoToRecognition={(handle) => question.setSheet({ kind: 'recognition', handle })}
          onPage={(key) => question.setSheet({ kind: 'field', key })}
          onClose={close}
        />
      )}
      {shown?.kind === 'stage' &&
        (() => {
          const composing = shown.fresh
          const stage = composing ?? draft.stages.find((one) => one.key === shown.key)
          if (stage === undefined) return null
          const route = stagesOn(draft, stage.chain)
          const at = composing === undefined ? route.indexOf(stage) : (shown.at ?? route.length)
          return (
            <StageSheet
              // the panel edits a copy, and a copy belongs to one step
              key={stage.key}
              open={sheet?.kind === 'stage'}
              batchId={batchId}
              stage={stage}
              fresh={composing !== undefined}
              route={route}
              at={at}
              options={options}
              removable={stage.chain === 'escalation' || route.length > 1}
              onApply={(next, place) => {
                question.applyStage(next, place)
                close()
                if (composing !== undefined) focusStepSoon(next.key)
              }}
              onApplyAndAdd={(next, place) => {
                question.applyStage(next, place)
                question.addStage(next.chain, place + 1)
              }}
              onRemove={() => {
                question.removeStage(stage.key)
                close()
              }}
              onClose={close}
            />
          )
        })()}
      {shown?.kind === 'new-field' && (
        <AddFieldDialog
          open={sheet?.kind === 'new-field'}
          materialRange={materialRange}
          onAdd={(field) => {
            question.setDraft((previous) => ({
              ...previous,
              fields: [...previous.fields, field],
            }))
            close()
          }}
          onClose={close}
        />
      )}
      {asked?.kind === 'mapping' && (
        <Mapping question={question} asked={asked} open={ask?.kind === 'mapping'} />
      )}
      {asked !== null && asked.kind !== 'mapping' && (
        <Asked
          question={question}
          asked={asked}
          open={ask !== null && ask.kind !== 'mapping'}
          onGo={onGo}
        />
      )}
    </>
  )
}

/** which option of a field stands for which answer, before the two become one */
function Mapping({
  question,
  asked,
  open,
}: {
  question: Question
  asked: Extract<Ask, { kind: 'mapping' }>
  open: boolean
}) {
  const recognition = question.recognitionOf(asked.handle)
  const seat = question.parameterOf(asked.handle)
  const field = question.draft.fields.find((one) => one.id === asked.fieldId)
  if (recognition === undefined || seat === undefined || field === undefined) return null
  const admitted = admittedSchemaOf(recognition, seat.schema) as ChoiceSchema
  const labels = admitted['x-qualy-enumLabels'] ?? {}
  return (
    <ChoiceMappingDialog
      open={open}
      fieldName={field.label}
      recognitionName={recognition.label}
      fieldOptions={field.options
        .filter((one) => one.enabled)
        .map((one) => ({ id: one.id, label: one.label }))}
      recognitionOptions={admitted.enum.map((value) => ({ value, label: labels[value] ?? value }))}
      onConfirm={(mapping) => question.applyMapping(asked.handle, asked.fieldId, mapping)}
      onClose={() => question.setAsk(null)}
    />
  )
}

/** the plain questions: what is about to happen, and the one press that lets it */
function Asked({
  question,
  asked,
  open,
  onGo,
}: {
  question: Question
  asked: Exclude<Ask, { kind: 'mapping' }>
  open: boolean
  onGo: (area: EditorArea) => void
}) {
  const locale = useLocale()
  const listJoin = useList()
  const { draft, contract } = question
  const words = ((): {
    title: string
    body: string
    confirm: string
    destructive?: boolean
    act: () => void
  } => {
    switch (asked.kind) {
      case 'delete-field': {
        const field = draft.fields.find((one) => one.key === asked.key)
        const link = field === undefined ? undefined : linkOf(draft, contract, field.id)
        return {
          title: m.items_deleteFieldTitle({ name: field?.label ?? '' }),
          body:
            link === undefined
              ? m.items_deleteFieldHint()
              : m.items_deleteLinkedHint({
                  name: parameterTitle(contract, link.parameter, locale),
                }),
          confirm: m.items_delete(),
          destructive: true,
          act: () => question.removeField(asked.key),
        }
      }
      case 'disable-option': {
        const field = draft.fields.find((one) => one.key === asked.key)
        const option = field?.options.find((one) => one.id === asked.optionId)
        return {
          title: m.items_disableOptionTitle({ name: option?.label ?? '' }),
          body: m.items_disableOptionHint(),
          confirm: m.items_disable(),
          act: () => question.disableOption(asked.key, asked.optionId),
        }
      }
      case 'to-direct':
        return {
          title: m.items_toDirectTitle(),
          body: m.items_toDirectHint({
            count: asked.handles.length,
            names: listJoin(
              asked.handles.map((handle) => question.recognitionOf(handle)?.label ?? ''),
            ),
          }),
          confirm: m.items_toDirectConfirm(),
          act: () => question.toDirect(asked.handles),
        }
      case 'to-automatic':
        return {
          title: m.items_toAutomaticTitle(),
          body: m.items_toAutomaticHint({
            count: asked.parameters.length,
            names: listJoin(
              asked.parameters.map((parameter) => parameterTitle(contract, parameter, locale)),
            ),
          }),
          confirm: m.items_goToScoring(),
          act: () => onGo('scoring'),
        }
      case 'replace-route':
        return {
          title: m.items_routeReplaceTitle(),
          body: m.items_routeReplaceHint(),
          confirm: m.items_routeReplace(),
          act: () => question.takeRoute(asked.stages),
        }
      case 'adjust': {
        const recognition = question.recognitionOf(asked.handle)
        const seat = question.parameterOf(asked.handle)
        const field = draft.fields.find((one) => one.id === asked.fieldId)
        const admitted =
          recognition === undefined || seat === undefined
            ? null
            : admittedSchemaOf(recognition, seat.schema)
        const present = (one: FieldDraft) => {
          const schema = fieldSchemaOf(one)
          return schema === null ? '' : boundsWords(schema, locale, listJoin)
        }
        return {
          title: m.items_adjustTitle(),
          body: m.items_adjustHint({
            field: field?.label ?? '',
            current: field === undefined ? '' : present(field),
            next: admitted === null ? '' : boundsWords(admitted, locale, listJoin),
          }),
          confirm: m.items_linkAdjustAction(),
          act: () => question.linkField(asked.handle, asked.fieldId),
        }
      }
    }
  })()
  return (
    <ConfirmDialog
      open={open}
      title={words.title}
      description={words.body}
      confirmLabel={words.confirm}
      cancelLabel={commonMessages.action_cancel()}
      tone={words.destructive === true ? 'destructive' : 'default'}
      onConfirm={() => {
        words.act()
        question.setAsk(null)
      }}
      onCancel={() => question.setAsk(null)}
    />
  )
}
