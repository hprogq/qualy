import * as stylex from '@stylexjs/stylex'
import { useMemo, useState, type ReactNode } from 'react'
import { inputOrder } from '@qualy/value-schema'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { downloadText, fileNameOf } from '@qualy/ui/download'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { EmptyRow } from '@qualy/ui/empty-row'
import { toast } from '@qualy/ui/toast'
import { DownloadIcon, LockIcon, MoreHorizontalIcon } from 'lucide-react'
import { emptyContent, type FormulaContent } from '../../content.ts'
import { EditorArrival, LazySourceViewer } from '../code/lazy-editors.ts'
import { useAsker } from '../code/use-asker.ts'
import { isBlank, type DraftExample } from '../draft/content.ts'
import { useTryRecords } from '../draft/try-records.ts'
import type { Compilation } from '../language/use-compilation.ts'
import type { Tried } from '../language/use-outcomes.ts'
import { languageClient, type LanguageState } from '../language/use-language.ts'
import { ParametersTable } from '../parameters/ParametersTable.tsx'
import { ExampleSheet } from '../workbench/ExampleSheet.tsx'
import { ExamplesPanel } from '../workbench/ExamplesPanel.tsx'
import { TryRecordsDrawer } from '../workbench/TryRecordsDrawer.tsx'
import { TryRunPanel } from '../workbench/TryRunPanel.tsx'
import { formulaMark, useTrial } from '../workbench/use-trial.ts'
import { WorkbenchBar } from '../workbench/WorkbenchBar.tsx'
import { WorkbenchLayout, type WorkbenchTab } from '../workbench/WorkbenchLayout.tsx'
import type { Tone } from '../workbench/workbench-parts.tsx'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import * as m from '#messages'

// A state of a formula that is only read - a publication, or a saved revision
// of its draft - in the same frame its author works in. It can be tried like
// the draft, and nothing about it can be changed: its examples open in the
// sheet they were written in, with every field at rest.

const styles = stylex.create({
  statusName: {
    minWidth: 0,
    maxWidth: '24rem',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  statusRule: { width: 1, height: 10, flexShrink: 0, backgroundColor: tokens.border },
  sourceFill: { display: 'flex', minHeight: '18rem', flexGrow: 1, flexDirection: 'column' },
})

/** what the page gives every state of its history */
export interface FrozenPlace {
  readonly functionId: string
  readonly functionName: string
  readonly language: LanguageState
  readonly archived: boolean
  readonly narrow: boolean
  readonly titleRef: (node: HTMLElement | null) => void
  /** the page's editor lease, which the read-only source hangs on */
  readonly lease: string
  /** the bar's way into the versions, which the page owns */
  readonly versionsKey: ReactNode
  /** set when this state was opened from inside the page rather than linked to */
  readonly motion?: 'forward'
  readonly onBack: () => void
  readonly restoring: boolean
}

const NOTHING = emptyContent('')

export function FrozenView({
  place,
  kind,
  number,
  title,
  badge,
  about,
  gate,
  content,
  examples,
  compilation,
  tried,
  pending,
  sourceLabel,
  examplesTone,
  examplesEmpty,
  exampleHint,
  facts,
  infoKey,
  infoItem,
  restoreKey,
}: {
  readonly place: FrozenPlace
  readonly kind: 'release' | 'revision'
  readonly number: number
  readonly title: string
  /** beside the title: that it is the latest, or the current one */
  readonly badge: string | null
  /** under the title, after the formula's name */
  readonly about: string | null
  readonly gate: { readonly tone: Tone; readonly words: string }
  /** undefined until it has been read */
  readonly content: FormulaContent | undefined
  readonly examples: readonly DraftExample[]
  readonly compilation: Compilation
  /** by an example's key */
  readonly tried: ReadonlyMap<string, Tried>
  /** what stands in for all of it until then */
  readonly pending: ReactNode
  readonly sourceLabel: string
  readonly examplesTone?: Tone
  readonly examplesEmpty: string
  readonly exampleHint: string
  /** what else there is to know about it */
  readonly facts: { readonly label: string; readonly content: ReactNode }
  readonly infoKey?: ReactNode
  readonly infoItem?: ReactNode
  readonly restoreKey: ReactNode
}) {
  const { functionId, functionName, language, narrow, lease, onBack } = place
  const [panelTab, setPanelTab] = useState('examples')
  const [phoneTab, setPhoneTab] = useState('source')
  const [recordsOpen, setRecordsOpen] = useState(false)
  const [sheet, setSheet] = useState<{ key: string; open: boolean } | null>(null)
  const { source, parameters, language: languageId } = content ?? NOTHING
  const client = languageClient(language)
  const ask = useAsker(languageId, parameters)
  const code = useMemo(() => ({ id: languageId, client }), [languageId, client])
  const name = `${kind}-${String(number)}`

  // what this browser remembers trying against it
  const records = useTryRecords(functionId, `${kind}/${String(number)}`)
  const trial = useTrial({
    compilation,
    parameters,
    mark: formulaMark(source, parameters),
    onRan: records.add,
  })
  const loadIntoTry = (example: DraftExample) => {
    trial.load(example.input)
    setSheet((now) => (now === null ? null : { ...now, open: false }))
    setPhoneTab('try')
  }

  const download = () => {
    const filename = fileNameOf([functionName, title], `.${client?.extension ?? 'txt'}`)
    downloadText({ filename, text: source, type: 'text/plain;charset=utf-8' })
    toast.success(m.editor_downloaded({ file: filename }))
  }
  const nothing = content === undefined || isBlank(source)

  const sourcePane =
    content === undefined ? (
      pending
    ) : isBlank(source) ? (
      <div {...stylex.props(w.emptyFill)}>
        <EmptyRow>{m.revision_emptySource()}</EmptyRow>
      </div>
    ) : (
      <div {...stylex.props(styles.sourceFill)}>
        <EditorArrival fallback={pending}>
          <LazySourceViewer
            lease={lease}
            name={name}
            language={code}
            source={source}
            label={sourceLabel}
            ask={ask}
            data-testid={`formula-${kind}-source`}
          />
        </EditorArrival>
      </div>
    )
  const tryRun = (phone: boolean) => (
    <TryRunPanel
      title={m.editor_tryTitle()}
      narrow={phone}
      trial={trial}
      disabled={nothing}
      recordCount={records.records.length}
      onOpenRecords={() => setRecordsOpen(true)}
    />
  )
  const scroll = (node: ReactNode) => <div {...stylex.props(w.panelScroll)}>{node}</div>
  const tabs = (phone: boolean): readonly WorkbenchTab[] => [
    {
      value: 'examples',
      label: m.editor_tests(),
      ...(examplesTone === undefined ? {} : { tone: examplesTone }),
      count: examples.length,
      content: (
        <ExamplesPanel
          examples={examples}
          parameters={parameters}
          tried={tried}
          narrow={phone}
          openKey={sheet?.open === true ? sheet.key : null}
          onOpen={(key) => setSheet({ key, open: true })}
          onLoadIntoTry={loadIntoTry}
          empty={examplesEmpty}
        />
      ),
    },
    {
      value: 'parameters',
      label: m.parameters_label(),
      count: inputOrder(parameters).length,
      content: scroll(<ParametersTable parameters={parameters} />),
    },
    { value: 'facts', label: facts.label, content: scroll(facts.content) },
  ]
  const opened = examples.find(({ key }) => key === sheet?.key)

  return (
    <WorkbenchLayout
      narrow={narrow}
      testId={`formula-${kind}-view`}
      status={kind}
      {...(place.motion === undefined ? {} : { motion: place.motion })}
      bar={
        <WorkbenchBar
          narrow={narrow}
          frozen
          backLabel={m.history_backToDraft()}
          onBack={onBack}
          titleRef={place.titleRef}
          title={<span {...stylex.props(w.title)}>{title}</span>}
          badge={
            <>
              <span {...stylex.props(w.standing, w.standingOutline)}>
                <LockIcon size={11} aria-hidden />
                {m.history_readOnly()}
              </span>
              {badge === null ? null : (
                <span {...stylex.props(w.standing, w.standingQuiet)}>{badge}</span>
              )}
            </>
          }
          status={
            <>
              <span {...stylex.props(styles.statusName)}>{functionName}</span>
              {about === null ? null : (
                <>
                  <span aria-hidden {...stylex.props(styles.statusRule)} />
                  <span>{about}</span>
                </>
              )}
            </>
          }
          actions={
            <>
              {place.versionsKey}
              {infoKey}
              <Button variant="outline" size="sm" disabled={nothing} onClick={download}>
                <DownloadIcon aria-hidden />
                {m.history_downloadCode()}
              </Button>
              {restoreKey}
            </>
          }
          phoneActions={place.versionsKey}
          phoneMenu={
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={m.editor_moreActions()}>
                  <MoreHorizontalIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onBack}>{m.history_backToDraft()}</DropdownMenuItem>
                <DropdownMenuItem disabled={nothing} onSelect={download}>
                  {m.history_downloadCode()}
                </DropdownMenuItem>
                {infoItem}
              </DropdownMenuContent>
            </DropdownMenu>
          }
        />
      }
      source={sourcePane}
      tryRun={tryRun(false)}
      tryLabel={m.editor_tryTitle()}
      panelTabs={tabs(false)}
      panelTab={panelTab}
      onPanelTab={setPanelTab}
      panelLabel={m.release_details()}
      phoneTabs={[
        { value: 'source', label: m.editor_phoneSourceTab(), content: sourcePane },
        { value: 'try', label: m.editor_tryTitle(), content: tryRun(true) },
        ...tabs(true),
      ]}
      phoneTab={phoneTab}
      onPhoneTab={setPhoneTab}
      gate={{ label: m.history_title(), ...gate }}
      foot={restoreKey}
    >
      <ExampleSheet
        open={sheet?.open === true}
        narrow={narrow}
        example={opened}
        parameters={parameters}
        tried={sheet === null ? undefined : tried.get(sheet.key)}
        nameDefault=""
        hint={exampleHint}
        onClose={() => setSheet((now) => (now === null ? null : { ...now, open: false }))}
        onLoadIntoTry={() => {
          if (opened !== undefined) loadIntoTry(opened)
        }}
      />
      <TryRecordsDrawer
        open={recordsOpen}
        onOpenChange={setRecordsOpen}
        narrow={narrow}
        records={records.records}
        parameters={parameters}
        onPick={(record) => {
          trial.recall(record)
          setRecordsOpen(false)
        }}
        onClear={records.clear}
      />
    </WorkbenchLayout>
  )
}
