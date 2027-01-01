'use client'
import { useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRightIcon, CircleCheckIcon } from 'lucide-react'
import { Api } from '@qualy/api-kit/local'
import { formulaApiGroup } from '@qualy/plugin-assessment-formula/api'
import { CodeExcerpt, CodeWritten } from '@qualy/plugin-assessment-formula/client/code-excerpt'
import { CardLook, Lines, Row, Rows, Tall, Warned } from '@qualy/plugin-assistant/client/card'
import type { AssistantCardContext } from '@qualy/ui-contract'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useList } from '@qualy/web-i18n'
import {
  uncoverPage,
  useApi,
  useApiMutation,
  useApiQuery,
  useOpenObject,
  usePageNavigate,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import type { FormulaCard as Contents, ParameterFacts } from '../formula-card.ts'

const s = stylex.create({
  code: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  passed: { display: 'inline-flex', alignItems: 'center', gap: 7 },
  ok: { flexShrink: 0, color: t.success },
  quiet: { margin: 0, color: t.mutedForeground },
  words: { margin: 0, whiteSpace: 'pre-line', textWrap: 'var(--q-tidy-wrap)' },
  // as tall as a finger needs on a phone, said by the stylesheet so the
  // first frame already is
  key: {
    height: { default: 34, [breakpoints.phone]: 44 },
    flexGrow: { default: null, [breakpoints.phone]: 1 },
    flexBasis: { default: null, [breakpoints.phone]: 'calc(50% - 4px)' },
    paddingInline: 13,
    borderRadius: { default: 9, [breakpoints.phone]: 10 },
    fontSize: { default: 14, [breakpoints.phone]: 15 },
  },
  bone: { width: 96, height: { default: 34, [breakpoints.phone]: 44 }, borderRadius: 9 },
})
const client = Api.local(formulaApiGroup)

// What the assistant's card says about a formula: its lines, or those a change
// touches; what it takes in, and what its examples come to. The server worked
// all of it out from the source it would save.
export default function FormulaCard({ context }: { context: AssistantCardContext }) {
  const { part, object, status, review, reviewing } = context
  if (part === 'forming')
    return (
      <div {...stylex.props(s.code)}>
        <CodeWritten text={String(context.card)} label={m.cardCode()} />
      </div>
    )
  const card = context.card as Contents
  if (part === 'contents')
    return card.kind === 'change' ? <Changed card={card} /> : <InFull card={card} />
  if (status === 'pending' && review && !reviewing)
    return <CardLook onPress={review}>{m.cardCompare()}</CardLook>
  if (status === 'done' && object.id !== null)
    return <Saved id={object.id} created={card.kind === 'create'} />
  return null
}

const Passed = ({ count }: { count: number }) => (
  <Row name={m.cardTrial()}>
    <span {...stylex.props(s.passed)}>
      <CircleCheckIcon size={15} aria-hidden {...stylex.props(s.ok)} />
      {m.cardPassed({ count })}
    </span>
  </Row>
)
const Source = ({ code }: { code: NonNullable<Extract<Contents, { kind: 'create' }>['code']> }) => (
  <div {...stylex.props(s.code)}>
    <CodeExcerpt language={code.language} parts={code.parts} label={m.cardCode()} />
  </div>
)

function InFull({ card }: { card: Exclude<Contents, { kind: 'change' }> }) {
  const list = useList()
  const { inputs, moreInputs, passed, examples, more = 0 } = card
  return (
    <>
      {card.kind === 'create' && card.code && <Source code={card.code} />}
      <Rows>
        {card.kind === 'publish' && (
          <>
            <Row name={m.cardVersion()}>{m.cardVersionNo({ no: card.version })}</Row>
            <Row name={m.cardVersionName()}>{card.name}</Row>
            {card.notes && (
              <Tall name={m.cardVersionNotes()}>
                <p {...stylex.props(s.words)}>{card.notes}</p>
              </Tall>
            )}
          </>
        )}
        <Row name={m.cardParameters()}>
          {inputs.length === 0
            ? m.item_none()
            : moreInputs
              ? m.cardInputsMore({ names: list(inputs), count: inputs.length + moreInputs })
              : list(inputs)}
        </Row>
        <Passed count={passed} />
        <Examples name={m.cardExamples()} examples={examples} more={more} />
        <Altered names={examples.filter(({ was }) => was !== undefined).map(({ name }) => name)} />
      </Rows>
    </>
  )
}

function Changed({ card }: { card: Extract<Contents, { kind: 'change' }> }) {
  const list = useList()
  const words = useParameterWords()
  const { code, lines, parameters, named, passed, examples, shown, altered = [], more = 0 } = card
  const counted = ({ changed, added, removed }: typeof parameters) =>
    list(
      [
        added && m.cardAdded({ count: added }),
        changed && m.cardChanged({ count: changed }),
        removed && m.cardRemoved({ count: removed }),
      ].filter((said) => typeof said === 'string'),
    )
  const some = ({ changed, added, removed }: typeof parameters) => changed + added + removed > 0
  const listed = [
    ...altered.map(({ name, was, expected }) => ({ name, was: was ?? null, now: expected })),
    ...shown,
  ]
  return (
    <>
      {code && <Source code={code} />}
      <Rows>
        {!code && (
          <Row name={m.cardCode()}>
            {!lines
              ? m.cardLinesMany()
              : lines.added || lines.removed
                ? m.cardLines(lines)
                : m.cardSame()}
          </Row>
        )}
        {named ? (
          <>
            {named.added.length > 0 && (
              <Tall name={m.cardParametersAdded()}>
                <Lines items={named.added.map((one) => ({ name: one.name, more: words(one) }))} />
              </Tall>
            )}
            {named.changed.length > 0 && (
              <Tall name={m.cardParametersChanged()}>
                <Lines items={named.changed.map((one) => ({ name: one.name, more: words(one) }))} />
              </Tall>
            )}
            {named.removed.length > 0 && (
              <Tall name={m.cardParametersRemoved()}>
                <Lines items={named.removed.map(({ name }) => ({ name }))} />
              </Tall>
            )}
          </>
        ) : (
          some(parameters) && <Row name={m.cardParameters()}>{counted(parameters)}</Row>
        )}
        <Passed count={passed} />
        {some(examples) && (
          <Tall name={m.cardExamples()}>
            <Lines
              items={listed.map(({ name, was, now }) => ({
                name,
                more:
                  now === null
                    ? m.cardExampleGone()
                    : was === null
                      ? m.cardExampleNew({ value: now })
                      : was === now
                        ? m.cardAmount({ value: now })
                        : m.cardExampleTurned({ was, now }),
              }))}
            />
            {more > 0 && <p {...stylex.props(s.quiet)}>{m.cardMore({ count: more })}</p>}
          </Tall>
        )}
        <Altered names={altered.map(({ name }) => name)} />
      </Rows>
    </>
  )
}

type Listed = Exclude<Contents, { kind: 'change' }>['examples'][number]

/** every example by its name, with what it comes to */
function Examples({
  name,
  examples,
  more,
}: {
  name: string
  examples: readonly Listed[]
  more: number
}) {
  if (!examples.length) return null
  return (
    <Tall name={name}>
      <Lines
        items={examples.map(({ name: one, was, expected }) => ({
          name: one,
          more:
            expected === null
              ? m.cardExampleGone()
              : was !== undefined && was !== expected
                ? m.cardExampleTurned({ was, now: expected })
                : m.cardAmount({ value: expected }),
        }))}
      />
      {more > 0 && <p {...stylex.props(s.quiet)}>{m.cardMore({ count: more })}</p>}
    </Tall>
  )
}

/** those a trial had not come to before they were changed, which only a reader can judge */
function Altered({ names }: { names: readonly string[] }): ReactNode {
  const list = useList()
  if (!names.length) return null
  return (
    <Warned>
      {m.cardAlteredNote({ names: list(names.map((name) => m.cardNamed({ name }))) })}
    </Warned>
  )
}

const TYPED: Record<ParameterFacts['type'], () => string> = {
  text: m.item_typeText,
  integer: m.item_typeInteger,
  decimal: m.item_typeDecimal,
  date: m.item_typeDate,
  choice: m.item_typeChoice,
  boolean: m.item_typeBoolean,
}
/** what may be given for a parameter: its options, or what kind of thing it is and how far it goes */
function useParameterWords() {
  const list = useList()
  return ({ type, least, most, options }: ParameterFacts): string => {
    if (options?.length) return list(options)
    // a whole number without bounds has the widest there are for them
    const [from, to] = [least, most].map((bound) =>
      bound === undefined || Math.abs(bound) >= Number.MAX_SAFE_INTEGER ? undefined : bound,
    )
    const limits =
      from !== undefined && to !== undefined
        ? m.item_between({ least: from, most: to })
        : from !== undefined
          ? m.item_atLeast({ least: from })
          : to !== undefined
            ? m.item_atMost({ most: to })
            : undefined
    return limits === undefined ? TYPED[type]() : m.cardTyped({ type: TYPED[type](), limits })
  }
}

/**
 * The way to a formula that was saved. A new one can also be taken back, for
 * as long as nothing has happened to it since: that is read from the formula
 * itself, and until it is known the keys hold their place.
 */
function Saved({ id, created }: { id: string; created: boolean }) {
  const navigate = usePageNavigate()
  const api = useApi(client).assessmentFormula
  const q = useApiQuery(client).assessmentFormula
  const cache = useQueryClient()
  const params = { functionId: id }
  const detail = useQuery({
    ...q.getFormulaFunction.queryOptions({ params }),
    enabled: created,
    retry: false,
  })
  const formula = detail.data?.function
  const [asking, ask] = useState(false)
  const archive = useApiMutation({
    mutationFn: () => api.setFormulaFunctionStatus({ params, payload: { status: 'archived' } }),
    onSuccess: () => toast.success(m.cardArchived()),
    onError: () => toast.error(m.cardError()),
    onSettled: () => cache.invalidateQueries({ queryKey: q.key() }),
  })
  // told by the address, so it is known from the first frame
  const opened = useOpenObject()
  const here = opened?.type === 'formula' && opened.id === id
  if (created && detail.isPending)
    return (
      <span aria-hidden data-testid="assistant-card-keys-loading" {...stylex.props(s.passed)}>
        <Skeleton {...stylex.props(s.bone)} />
        {here ? null : <Skeleton {...stylex.props(s.bone)} />}
      </span>
    )
  const untouched =
    created &&
    formula?.status === 'active' &&
    formula.latestVersionNo === null &&
    formula.draftRevision === 1
  if (created && formula?.status === 'archived')
    return <p {...stylex.props(s.quiet)}>{m.cardArchived()}</p>
  if (here && !untouched) return null
  return (
    <>
      {!here && (
        <Button
          size="sm"
          variant="outline"
          {...stylex.props(s.key)}
          onClick={() => {
            uncoverPage()
            navigate('assessment-formula/editor', { params })
          }}
        >
          {m.cardOpen()}
          <ArrowRightIcon size={14} aria-hidden />
        </Button>
      )}
      {untouched && (
        <Button
          size="sm"
          variant="outline"
          disabled={archive.isPending}
          {...stylex.props(s.key)}
          onClick={() => ask(true)}
        >
          {m.cardUndo()}
        </Button>
      )}
      <ConfirmDialog
        open={asking}
        title={m.cardArchive()}
        description={m.cardArchiveNote()}
        confirmLabel={m.cardUndo()}
        cancelLabel={m.cardKeep()}
        tone="destructive"
        pending={archive.isPending}
        onConfirm={() => {
          ask(false)
          archive.mutate()
        }}
        onCancel={() => ask(false)}
      />
    </>
  )
}
