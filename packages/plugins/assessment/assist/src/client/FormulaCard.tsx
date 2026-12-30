'use client'
import { useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { Api } from '@qualy/api-kit/local'
import { formulaApiGroup } from '@qualy/plugin-assessment-formula/api'
import type { AssistantCardContext } from '@qualy/ui-contract'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Facts } from '@qualy/ui/screen'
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
import type { FormulaCard as Contents } from '../formula-card.ts'

const s = stylex.create({
  facts: { marginTop: 12 },
  shown: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) max-content', columnGap: 12 },
  name: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  value: { fontVariantNumeric: 'tabular-nums' },
  was: { color: t.mutedForeground },
  quiet: { color: t.mutedForeground },
  below: { display: 'block' },
  warn: { color: t.warningForeground },
  keys: { display: 'flex', gap: 8, marginTop: 12 },
  // as tall as a finger needs on a phone, said by the stylesheet so the
  // first frame already is
  key: { flex: '1 1 0', minWidth: 0, height: { default: 32, [breakpoints.phone]: 40 } },
  where: { margin: 0, marginTop: 12, fontSize: 13, lineHeight: 1.6, color: t.mutedForeground },
})
const client = Api.local(formulaApiGroup)

// What the assistant's card says about a formula: what one takes and comes
// to, when it is new or about to be published, or which of its lines and
// examples a change touches. The server worked all of it out from the source
// it would save.
export default function FormulaCard({ context }: { context: AssistantCardContext }) {
  const { part, object, status, review, reviewing } = context
  const card = context.card as Contents
  if (part === 'contents') {
    if (reviewing)
      return (
        <p data-testid="formula-review-where" {...stylex.props(s.where)}>
          {m.cardReviewing()}
        </p>
      )
    return card.kind === 'change' ? <Changed card={card} /> : <InFull card={card} />
  }
  if (status === 'pending' && review && !reviewing)
    return (
      <div {...stylex.props(s.keys)}>
        <Button size="sm" variant="outline" {...stylex.props(s.key)} onClick={review}>
          {m.cardCompare()}
        </Button>
      </div>
    )
  if (status === 'done' && object.id !== null)
    return <Saved id={object.id} created={card.kind === 'create'} />
  return null
}

function InFull({ card }: { card: Exclude<Contents, { kind: 'change' }> }) {
  const list = useList()
  const { inputs, moreInputs, passed, examples } = card
  return (
    <Facts
      columns={1}
      xstyle={s.facts}
      items={[
        ...(card.kind === 'publish'
          ? [
              { label: m.cardVersion(), value: m.cardVersionNo({ no: card.version }) },
              { label: m.cardVersionName(), value: card.name },
              ...(card.notes ? [{ label: m.cardVersionNotes(), value: card.notes }] : []),
            ]
          : []),
        {
          label: m.cardInputs(),
          value: moreInputs
            ? m.cardInputsMore({ names: list(inputs), count: inputs.length + moreInputs })
            : list(inputs),
        },
        { label: m.cardTrial(), value: m.cardPassed({ count: passed }) },
        ...alteredRows(examples.filter(({ was }) => was !== undefined)),
        ...rows(
          m.cardExamples(),
          examples.filter(({ was }) => was === undefined),
          others(card.more),
        ),
      ]}
    />
  )
}

function Changed({ card }: { card: Extract<Contents, { kind: 'change' }> }) {
  const list = useList()
  const { lines, parameters, passed, examples, shown, altered = [], more } = card
  const told = (
    { changed, added, removed }: typeof examples,
    words: Record<keyof typeof examples, typeof m.cardExamplesChanged>,
  ) => {
    const touched = [
      changed && words.changed({ count: changed }),
      added && words.added({ count: added }),
      removed && words.removed({ count: removed }),
    ].filter((said) => typeof said === 'string')
    return touched.length ? list(touched) : m.cardSame()
  }
  return (
    <Facts
      columns={1}
      xstyle={s.facts}
      items={[
        {
          label: m.cardCode(),
          value: !lines
            ? m.cardLinesMany()
            : lines.added || lines.removed
              ? m.cardLines(lines)
              : m.cardSame(),
        },
        {
          label: m.cardParameters(),
          value: told(parameters, {
            changed: m.cardParametersChanged,
            added: m.cardParametersAdded,
            removed: m.cardParametersRemoved,
          }),
        },
        { label: m.cardTrial(), value: m.cardPassed({ count: passed }) },
        {
          label: m.cardExamples(),
          value: told(examples, {
            changed: m.cardExamplesChanged,
            added: m.cardExamplesAdded,
            removed: m.cardExamplesRemoved,
          }),
        },
        ...alteredRows(altered),
        ...rows(
          m.cardSuchAs(),
          shown.map(({ name, was, now }) => ({
            name,
            expected: now,
            ...(was === null ? {} : { was }),
          })),
          others(more),
        ),
      ]}
    />
  )
}

type Listed = Exclude<Contents, { kind: 'change' }>['examples'][number]

/** examples under a label, with what is to be said below them; nothing where there is neither */
const rows = (label: string, examples: readonly Listed[], below?: ReactNode) =>
  examples.length || below
    ? [
        {
          label,
          value: (
            <>
              {examples.map(({ name, was, expected }, i) => (
                <Example key={i} name={name} was={was} now={expected} />
              ))}
              {below}
            </>
          ),
        },
      ]
    : []
/** those a trial had not come to before they were changed, which only a reader can judge */
const alteredRows = (examples: readonly Listed[]) =>
  rows(
    m.cardAltered(),
    examples,
    examples.length > 0 && <span {...stylex.props(s.below, s.warn)}>{m.cardAlteredNote()}</span>,
  )
/** how many there was no room for */
const others = (more = 0) =>
  more > 0 && <span {...stylex.props(s.below, s.quiet)}>{m.cardMore({ count: more })}</span>

/** one example by its name, with what it comes to: before as well, where that is another */
function Example({ name, was, now }: { name: string; was?: string; now: string | null }) {
  return (
    <span {...stylex.props(s.shown)}>
      <span title={name} {...stylex.props(s.name)}>
        {name}
      </span>
      <span {...stylex.props(s.value)}>
        {was !== undefined && was !== now && (
          <span {...stylex.props(s.was)}>
            {was}
            {' → '}
          </span>
        )}
        {now ?? <span {...stylex.props(s.quiet)}>{m.cardExampleGone()}</span>}
      </span>
    </span>
  )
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
      <div aria-hidden data-testid="assistant-card-keys-loading" {...stylex.props(s.keys)}>
        <Skeleton {...stylex.props(s.key)} />
        {here ? null : <Skeleton {...stylex.props(s.key)} />}
      </div>
    )
  const untouched =
    created &&
    formula?.status === 'active' &&
    formula.latestVersionNo === null &&
    formula.draftRevision === 1
  if (created && formula?.status === 'archived')
    return <p {...stylex.props(s.facts, s.quiet)}>{m.cardArchived()}</p>
  if (here && !untouched) return null
  return (
    <div {...stylex.props(s.keys)}>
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
    </div>
  )
}
