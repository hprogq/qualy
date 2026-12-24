import * as stylex from '@stylexjs/stylex'
import { useMemo, useState, type ReactNode } from 'react'
import { inputOrder } from '@qualy/value-schema'
import { Button } from '@qualy/ui/button'
import { PlusIcon } from 'lucide-react'
import { EditorArrival, LazyCodeEditor, revealInDraft } from '../code/lazy-editors.ts'
import { useAsker } from '../code/use-asker.ts'
import { exampleName, isBlank, newKey, type DraftExample } from '../draft/content.ts'
import { useTryRecords } from '../draft/try-records.ts'
import type { Draft } from '../draft/use-draft.ts'
import type { Compilation } from '../language/use-compilation.ts'
import type { Tried } from '../language/use-outcomes.ts'
import type { FormulaLanguageClient } from '../language/index.ts'
import { ParameterSheet } from '../parameters/ParameterSheet.tsx'
import { ParametersTable } from '../parameters/ParametersTable.tsx'
import {
  followRemoval,
  followRename,
  withOrder,
  withoutParameter,
} from '../parameters/parameter-form.ts'
import { CompilePanel, CopyProblems } from './CompilePanel.tsx'
import { problemsOf } from './compile-state.ts'
import { KeptDraft } from './DraftNotices.tsx'
import type { DraftStanding } from './draft-standing.ts'
import { EditorWaiting } from './EditorWaiting.tsx'
import { inputFrom } from './example-input.ts'
import { ExampleSheet } from './ExampleSheet.tsx'
import { ExamplesPanel } from './ExamplesPanel.tsx'
import { BLANK_EXAMPLE, NewExampleDialog, type WrittenExample } from './NewExampleDialog.tsx'
import { PhoneStrip } from './PhoneStrip.tsx'
import { phoneStyles } from './phone-styles.ts'
import { TryRecordsDrawer } from './TryRecordsDrawer.tsx'
import { TryRunPanel } from './TryRunPanel.tsx'
import { formulaMark, useTrial } from './use-trial.ts'
import { WorkbenchLayout, type WorkbenchGate, type WorkbenchTab } from './WorkbenchLayout.tsx'
import { ToneDot } from './workbench-parts.tsx'
import { workbenchStyles as w } from './workbench-styles.ts'
import * as m from '#messages'

// The draft in the workbench: written on the left, tried on the right, and
// under both what stands between it and a publication - its parameters, its
// examples and what the compiler makes of it.

export type PanelTab = 'parameters' | 'examples' | 'compile'

export function DraftView({
  functionId,
  status,
  draft,
  language,
  compilation,
  tried,
  standing,
  lease,
  narrow,
  motion,
  tab,
  onTab,
  phoneTab,
  onPhoneTab,
  bar,
  notices,
  beginning,
  foot,
  onTakeKept,
  children,
}: {
  readonly functionId: string
  readonly status: 'active' | 'archived'
  readonly draft: Draft
  readonly language: { readonly id: string; readonly client: FormulaLanguageClient | null }
  readonly compilation: Compilation
  readonly tried: ReadonlyMap<string, Tried>
  readonly standing: DraftStanding
  /** the page's editor lease */
  readonly lease: string
  readonly narrow: boolean
  readonly motion?: 'back'
  readonly tab: PanelTab
  readonly onTab: (tab: PanelTab) => void
  readonly phoneTab: string
  readonly onPhoneTab: (tab: string) => void
  readonly bar: ReactNode
  readonly notices: ReactNode
  /** the ways to begin, where nothing is written yet */
  readonly beginning: ReactNode | null
  /** a phone's two decisions */
  readonly foot: ReactNode
  readonly onTakeKept: () => void
  readonly children?: ReactNode
}) {
  const { source, parameters, examples } = draft.content
  const archived = status === 'archived'
  const ask = useAsker(language.id, parameters)
  const problems = useMemo(
    () => problemsOf(compilation, language.client),
    [compilation, language.client],
  )
  const see = (where: PanelTab) => {
    onTab(where)
    onPhoneTab(where)
  }

  // ---- trying it ------------------------------------------------------------
  const mark = formulaMark(source, parameters)
  const records = useTryRecords(functionId, 'draft')
  const [recordsOpen, setRecordsOpen] = useState(false)
  const trial = useTrial({
    compilation,
    parameters,
    mark,
    onRan: (ran) => records.add({ ...ran, mark }),
  })

  // ---- the examples -----------------------------------------------------------
  const [sheet, setSheet] = useState<{ readonly key: string; readonly open: boolean } | null>(null)
  // an example being written out, and what it starts from when a try opened it
  const [adding, setAdding] = useState<{ open: boolean; from: WrittenExample }>({
    open: false,
    from: BLANK_EXAMPLE,
  })
  const editing = examples.findIndex(({ key }) => key === sheet?.key)
  const change = (key: string, next: Partial<Omit<DraftExample, 'key'>>) =>
    draft.edit((now) => ({
      examples: now.examples.map((one) => (one.key === key ? { ...one, ...next } : one)),
    }))
  const remove = (key: string) =>
    draft.edit((now) => ({ examples: now.examples.filter((one) => one.key !== key) }))
  /**
   * An example's input, taken over by the try column. It leaves the reader
   * where the values now are: the sheet it was pressed in closes, and a phone
   * turns to the try tab.
   */
  const loadIntoTry = ({ input }: DraftExample) => {
    trial.load(input)
    setSheet((now) => (now === null ? null : { ...now, open: false }))
    onPhoneTab('try')
  }

  // ---- the parameters -----------------------------------------------------------
  const [parameter, setParameter] = useState<{
    readonly open: boolean
    readonly name: string | null
  }>({ open: false, name: null })
  const closeParameter = () => setParameter((now) => ({ ...now, open: false }))
  const removeParameter = (name: string) => {
    draft.edit((now) => ({
      parameters: withoutParameter(now.parameters, name),
      examples: followRemoval(now.examples, name),
    }))
    closeParameter()
  }

  const parametersBody = (
    <div {...stylex.props(w.panelScroll)}>
      <ParametersTable
        parameters={parameters}
        {...(archived
          ? {}
          : {
              editing: {
                onOpen: (name: string) => setParameter({ open: true, name }),
                onRemove: removeParameter,
                onMove: (from: number, to: number) =>
                  draft.edit((now) => ({ parameters: withOrder(now.parameters, from, to) })),
              },
            })}
      />
    </div>
  )
  const parametersActions = archived ? null : (
    <Button
      variant="ghost"
      size="xs"
      data-testid="formula-parameter-add"
      onClick={() => setParameter({ open: true, name: null })}
    >
      <PlusIcon aria-hidden />
      {m.parameter_add()}
    </Button>
  )

  const examplesBody = (phone: boolean) => (
    <ExamplesPanel
      examples={examples}
      parameters={parameters}
      tried={tried}
      narrow={phone}
      openKey={sheet?.open === true ? sheet.key : null}
      onOpen={(key) => setSheet({ key, open: true })}
      {...(archived
        ? {}
        : {
            onLoadIntoTry: loadIntoTry,
            editing: {
              onDuplicate: (example: DraftExample) =>
                draft.edit((now) => ({
                  examples: [...now.examples, { ...example, key: newKey() }],
                })),
              onRemove: remove,
            },
          })}
    />
  )
  const examplesActions = archived ? null : (
    <Button
      variant="ghost"
      size="xs"
      data-testid="formula-example-add"
      onClick={() => setAdding({ open: true, from: BLANK_EXAMPLE })}
    >
      <PlusIcon aria-hidden />
      {m.editor_addTest()}
    </Button>
  )

  const compileBody = (
    <CompilePanel
      compilation={compilation}
      problems={problems}
      onPlace={({ line, column }) => {
        onPhoneTab('source')
        void revealInDraft(lease, line, column)
      }}
    />
  )

  // ---- the line at the foot -------------------------------------------------------
  const step = (words: string, act: () => void) => (
    <button
      type="button"
      data-testid="formula-gate-action"
      onClick={act}
      {...stylex.props(w.quietAction)}
    >
      {words}
    </button>
  )
  // the first thing standing in the way, in the order a publication would meet
  // it, and the one step that settles it
  const gate = ((): WorkbenchGate => {
    const line = { label: m.editor_panel(), testId: 'formula-gate' }
    const { compile, parameters: words, examples: cases } = standing
    if (compile.state !== 'passed') {
      return {
        ...line,
        tone: compile.tone,
        words: compile.words,
        ...(compile.state === 'failed'
          ? { action: step(m.editor_seeProblems(), () => see('compile')) }
          : compilation.state === 'unavailable'
            ? { action: step(m.review_retry(), compilation.retry) }
            : {}),
      }
    }
    if (words.blocks) {
      return {
        ...line,
        tone: words.tone,
        words: words.words,
        action: step(m.parameter_see(), () => see('parameters')),
      }
    }
    const { adopt } = cases
    return {
      ...line,
      tone: cases.tone,
      words: cases.words,
      ...(archived
        ? {}
        : {
            action:
              adopt !== null
                ? step(m.editor_adoptActual({ value: adopt.amount }), () =>
                    change(adopt.key, { expected: adopt.amount }),
                  )
                : examples.length === 0
                  ? step(m.editor_addTest(), () => setAdding({ open: true, from: BLANK_EXAMPLE }))
                  : step(m.editor_goExamples(), () => see('examples')),
          }),
    }
  })()

  // ---- the source -------------------------------------------------------------------
  const sourcePane = beginning ?? (
    <>
      <EditorArrival fallback={<EditorWaiting />}>
        <LazyCodeEditor
          lease={lease}
          language={language}
          value={source}
          onChange={(next) => draft.edit(() => ({ source: next }))}
          seed={draft.seed}
          readOnly={archived}
          label={m.editor_source()}
          problems={problems}
          ask={ask}
        />
      </EditorArrival>
      {draft.kept === null ? null : (
        <KeptDraft kept={draft.kept} onTake={onTakeKept} onDrop={draft.dropKept} />
      )}
    </>
  )
  const tryPane = (phone: boolean) => (
    <TryRunPanel
      title={m.editor_tryTitle()}
      narrow={phone}
      trial={trial}
      disabled={archived}
      onKeep={(expected) =>
        setAdding({
          open: true,
          from: { name: '', input: inputFrom(parameters, trial.drafts), expected },
        })
      }
      recordCount={records.records.length}
      onOpenRecords={() => setRecordsOpen(true)}
    />
  )

  const count = inputOrder(parameters).length
  const tabs = (phone: boolean): readonly WorkbenchTab[] => [
    {
      value: 'parameters',
      label: m.parameters_label(),
      tone: standing.parameters.blocks ? standing.parameters.tone : 'quiet',
      count,
      content: phone ? (
        <div {...stylex.props(phoneStyles.part)}>
          <PhoneStrip>{parametersActions}</PhoneStrip>
          {parametersBody}
        </div>
      ) : (
        parametersBody
      ),
    },
    {
      value: 'examples',
      label: m.editor_tests(),
      tone: standing.examples.tone,
      count: examples.length,
      content: phone ? (
        <div {...stylex.props(phoneStyles.part)}>
          <PhoneStrip>{examplesActions}</PhoneStrip>
          {examplesBody(true)}
        </div>
      ) : (
        examplesBody(false)
      ),
    },
    {
      value: 'compile',
      label: m.report_diagnostics(),
      tone: standing.compile.tone,
      ...(problems.length === 0 ? {} : { count: problems.length }),
      content: compileBody,
    },
  ]
  // A phone shows the code and what the compiler made of it on different
  // tabs, so a strip over the code says that there is something to read.
  const compileStrip =
    standing.compile.state !== 'failed' ? null : (
      <div data-testid="formula-compile-strip" {...stylex.props(phoneStyles.strip)}>
        <span {...stylex.props(phoneStyles.bad)}>
          <ToneDot tone="bad" />
          {m.editor_compileFailed()}
        </span>
        <span {...stylex.props(w.spring)} />
        <button
          type="button"
          data-testid="formula-see-compile"
          onClick={() => onPhoneTab('compile')}
          {...stylex.props(w.quietAction)}
        >
          {m.editor_seeProblems()}
        </button>
      </div>
    )
  const phoneTabs: readonly WorkbenchTab[] = [
    {
      value: 'source',
      label: m.editor_phoneSourceTab(),
      content: (
        <div {...stylex.props(phoneStyles.part)}>
          {compileStrip}
          <div {...stylex.props(phoneStyles.editor)}>{sourcePane}</div>
        </div>
      ),
    },
    { value: 'try', label: m.editor_tryTitle(), content: tryPane(true) },
    ...tabs(true),
  ]

  return (
    <WorkbenchLayout
      narrow={narrow}
      testId="formula-editor"
      status={status}
      {...(motion === undefined ? {} : { motion })}
      bar={bar}
      notices={notices}
      source={sourcePane}
      tryRun={tryPane(false)}
      tryLabel={m.editor_tryTitle()}
      panelTabs={tabs(false)}
      panelTab={tab}
      onPanelTab={(next) => onTab(next as PanelTab)}
      panelActions={
        tab === 'compile' ? (
          <CopyProblems problems={problems} />
        ) : tab === 'examples' ? (
          examplesActions
        ) : (
          parametersActions
        )
      }
      panelLabel={m.editor_checks()}
      phoneTabs={phoneTabs}
      phoneTab={phoneTabs.some(({ value }) => value === phoneTab) ? phoneTab : 'source'}
      onPhoneTab={onPhoneTab}
      {...(isBlank(source) && beginning !== null ? {} : { gate })}
      foot={foot}
    >
      <ExampleSheet
        open={sheet?.open === true}
        narrow={narrow}
        example={examples[editing]}
        parameters={parameters}
        tried={sheet === null ? undefined : tried.get(sheet.key)}
        nameDefault={exampleName({ name: '' }, Math.max(editing, 0))}
        hint={m.examples_editHint()}
        onClose={() => setSheet((now) => (now === null ? null : { ...now, open: false }))}
        {...(archived || sheet === null
          ? {}
          : {
              onChange: (next) => change(sheet.key, next),
              onRemove: () => remove(sheet.key),
              onLoadIntoTry: () => {
                if (examples[editing] !== undefined) loadIntoTry(examples[editing])
              },
            })}
      />
      <NewExampleDialog
        open={adding.open}
        parameters={parameters}
        initial={adding.from}
        nameDefault={exampleName({ name: '' }, examples.length)}
        onClose={() => setAdding((now) => ({ ...now, open: false }))}
        onAdd={(written) => {
          draft.edit((now) => ({ examples: [...now.examples, { key: newKey(), ...written }] }))
          setAdding((now) => ({ ...now, open: false }))
          onTab('examples')
        }}
      />
      <ParameterSheet
        open={parameter.open}
        narrow={narrow}
        parameters={parameters}
        name={parameter.name}
        onClose={closeParameter}
        onRemove={removeParameter}
        onDone={(edit) => {
          draft.edit((now) => ({
            parameters: edit.parameters,
            examples:
              edit.was === null
                ? now.examples
                : followRename(now.examples, edit.was, edit.name, edit.options),
          }))
          closeParameter()
        }}
      />
      <TryRecordsDrawer
        open={recordsOpen}
        onOpenChange={setRecordsOpen}
        narrow={narrow}
        records={records.records}
        parameters={parameters}
        mark={mark}
        onPick={(record) => {
          trial.recall(record)
          setRecordsOpen(false)
        }}
        onClear={records.clear}
      />
      {children}
    </WorkbenchLayout>
  )
}
