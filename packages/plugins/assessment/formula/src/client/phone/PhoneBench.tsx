import * as stylex from '@stylexjs/stylex'
import { useState, type ReactNode } from 'react'
import { generated } from '@qualy/ui/generated'
import { FolioRise } from '@qualy/ui/folio'
import { SparkleIcon } from 'lucide-react'
import { EXAMPLES_LIMIT } from '../../limits.ts'
import { Button } from '@qualy/ui/button'
import { added, changed, copied, removed } from '../examples/edits.ts'
import { useRowOrder } from '../examples/use-row-order.ts'
import { amountOf } from '../language/use-outcomes.ts'
import { TrialPanel } from '../trial/TrialPanel.tsx'
import { amountWords } from '../words/amount-words.ts'
import { AskKey, type Ask } from '../workbench/AskKey.tsx'
import type { Bench } from '../workbench/bench.ts'
import { CodePane } from '../workbench/CodePane.tsx'
import type { DraftEnd } from '../workbench/DraftEnds.tsx'
import { PublishKey, SaveKey } from '../workbench/DraftKeys.tsx'
import type { DraftState } from '../workbench/draft-state.ts'
import { ProblemList } from '../workbench/ProblemList.tsx'
import { ExampleSheet } from './ExampleSheet.tsx'
import { PhoneExamples, type PhoneRow } from './PhoneExamples.tsx'
import { PhoneFrame, PhoneWaits } from './PhoneFrame.tsx'
import { PhoneParameters } from './PhoneParameters.tsx'
import * as m from '#messages'

const styles = stylex.create({
  notices: { flexShrink: 0 },
  spring: { flexGrow: 1 },
  adopt: { height: 44, borderRadius: 10, fontSize: 15 },
  mark: { width: 17, height: 17, flexShrink: 0 },
})

type Tab = 'code' | 'examples' | 'parameters' | 'trial'

/** the draft in the hand: one of its parts at a time */
export function PhoneBench({
  bench,
  end,
  state,
  titleRef,
  notices,
  beginning,
  trying,
  onTrying,
  proposal,
  onTakeKept,
}: {
  readonly bench: Bench
  readonly end: DraftEnd
  readonly state: DraftState
  readonly titleRef?: (node: HTMLElement | null) => void
  readonly notices: ReactNode
  /** the ways to begin, where nothing is written yet */
  readonly beginning: ReactNode | null
  /** the try is what is open */
  readonly trying: boolean
  readonly onTrying: (trying: boolean) => void
  /** something is proposed, and the way to it */
  readonly proposal: (() => void) | null
  readonly onTakeKept: () => void
}) {
  const { archived, asking, compilation, draft, place, problems, standing } = bench
  const { examples, parameters } = draft.content
  const [faults, setFaults] = useState(false)
  const there: Tab = trying
    ? 'trial'
    : place.kind === 'examples' || place.kind === 'parameters'
      ? place.kind
      : 'code'
  // Pressed, and what is open from then on: the address says so a moment
  // later, and on the way there the one before the try would show again.
  const [to, setTo] = useState<Tab | null>(null)
  if (to === there) setTo(null)
  const on = to ?? there
  const errors = problems.some(({ severity }) => severity === 'error')
  const ask: Ask | null =
    on === 'code'
      ? errors
        ? 'fix'
        : 'check'
      : on === 'examples'
        ? standing.failing > 0
          ? 'mend'
          : 'examples'
        : null
  const asks = asking !== null && ask !== null
  const tabs = [
    { key: 'code', label: m.editor_phoneSourceTab() },
    {
      key: 'examples',
      label: m.editor_tests(),
      count: examples.length,
      bad: standing.failing > 0,
    },
    {
      key: 'parameters',
      label: m.parameters_label(),
      count: Object.keys(parameters.properties).length,
    },
    { key: 'trial', label: m.editor_tryTitle() },
  ] as const
  return (
    <>
      <PhoneFrame<Tab>
        name={bench.formula.name}
        titleRef={titleRef}
        state={state}
        ends={
          <>
            {/* out of the thumb's way: what is published stays published */}
            {!archived && <PublishKey stops={end.publishStops} small onPublish={end.onPublish} />}
            {end.menu}
          </>
        }
        above={
          proposal === null ? null : (
            <PhoneWaits
              icon={<SparkleIcon aria-hidden {...stylex.props(generated.mark, styles.mark)} />}
              onOpen={proposal}
            >
              <span {...stylex.props(generated.ink)}>{m.review_waiting()}</span>
            </PhoneWaits>
          )
        }
        verdict={standing.verdict}
        onVerdict={(about) => {
          if (about === 'problems') return setFaults(true)
          onTrying(false)
          bench.onGo({ kind: about })
        }}
        tabs={tabs}
        on={on}
        onTab={(tab) => {
          setTo(tab)
          onTrying(tab === 'trial')
          if (tab !== 'trial') bench.onGo({ kind: tab })
        }}
        bare={on === 'trial'}
        foot={
          on === 'trial' || beginning !== null || archived || !(draft.dirty || asks) ? null : (
            <>
              {asks && <AskKey ask={ask} asking={asking} wide />}
              {draft.dirty && (
                <SaveKey saving={end.saving} shut={end.saveShut} wide onSave={end.onSave} />
              )}
            </>
          )
        }
      >
        <div {...stylex.props(styles.notices)}>{notices}</div>
        {on === 'trial' ? (
          <TrialPanel trial={bench.trial} lit={null} titled={false} phone />
        ) : on === 'examples' ? (
          <Examples bench={bench} onTry={() => onTrying(true)} />
        ) : on === 'parameters' ? (
          <PhoneParameters
            parameters={parameters}
            unused={bench.unused}
            {...(archived ? {} : { editing: bench.parameters })}
          />
        ) : (
          (beginning ?? <CodePane bench={bench} onTakeKept={onTakeKept} />)
        )}
      </PhoneFrame>
      <FolioRise
        open={faults}
        title={m.problems_title()}
        short
        flush
        onClose={() => setFaults(false)}
      >
        <ProblemList
          compilation={compilation}
          problems={problems}
          phone
          onPlace={(at) => {
            setFaults(false)
            onTrying(false)
            bench.onPlace(at)
          }}
        />
      </FolioRise>
    </>
  )
}

function Examples({ bench, onTry }: { readonly bench: Bench; readonly onTry: () => void }) {
  const { archived, draft, tried, trial } = bench
  const { examples, parameters } = draft.content
  const [sheet, setSheet] = useState<{ readonly open: boolean; readonly key: string | null }>({
    open: false,
    key: null,
  })
  const close = () => setSheet((now) => ({ ...now, open: false }))
  const order = useRowOrder(
    examples.map(({ key }) => key),
    tried,
    sheet.open,
  )
  const full = examples.length >= EXAMPLES_LIMIT
  const change = (next: (now: typeof examples) => typeof examples, typing?: string) =>
    draft.edit(({ examples: now }) => ({ examples: next(now) }), typing)
  /** what it came to, where that is not what it should */
  const adopts = (key: string): string | undefined => {
    const one = tried.get(key)
    if (archived || one?.fresh !== true) return undefined
    return one.verdict === 'failed' || one.verdict === 'unexpected'
      ? amountOf(one.outcome)
      : undefined
  }
  const rows = order.flatMap((key): PhoneRow[] => {
    const index = examples.findIndex((one) => one.key === key)
    const example = examples[index]
    if (example === undefined) return []
    const amount = adopts(key)
    return [
      {
        key,
        example,
        index,
        tried: tried.get(key),
        ...(amount === undefined
          ? {}
          : {
              under: (
                <>
                  {example.expected === ''
                    ? m.examples_noExpectation()
                    : m.examples_expectedIs({ value: amountWords(example.expected) })}
                  <span {...stylex.props(styles.spring)} />
                  <Button
                    variant="outline"
                    data-testid="formula-example-adopt"
                    onClick={() => change((now) => changed(now, key, { expected: amount }))}
                    className={stylex.props(styles.adopt).className}
                  >
                    {m.examples_adopt()}
                  </Button>
                </>
              ),
            }),
      },
    ]
  })
  const opened = examples.findIndex(({ key }) => key === sheet.key)
  const example = examples[opened] ?? null
  const amount = example === null ? undefined : adopts(example.key)
  const put = (next: readonly [typeof examples, string]) => {
    change(() => next[0])
    setSheet({ open: true, key: next[1] })
  }
  return (
    <>
      <PhoneExamples
        rows={rows}
        onOpen={(key) => setSheet({ open: true, key })}
        onAdd={archived || full ? undefined : () => put(added(examples))}
      />
      <ExampleSheet
        open={sheet.open}
        parameters={parameters}
        example={example}
        index={opened}
        tried={example === null ? undefined : tried.get(example.key)}
        writable={!archived}
        onChange={(next) =>
          change((now) => now.map((one) => (one.key === next.key ? next : one)), next.key)
        }
        onClose={close}
        acts={
          example === null
            ? {}
            : {
                onAdopt:
                  amount === undefined
                    ? undefined
                    : () => change((now) => changed(now, example.key, { expected: amount })),
                onTry: () => {
                  trial.load(example.input)
                  close()
                  onTry()
                },
                onCopy:
                  archived || full
                    ? undefined
                    : () =>
                        put(copied(examples, example.key, (name) => m.examples_copyOf({ name }))),
                onRemove: archived
                  ? undefined
                  : () => {
                      close()
                      change((now) => removed(now, example.key))
                    },
              }
        }
      />
    </>
  )
}
