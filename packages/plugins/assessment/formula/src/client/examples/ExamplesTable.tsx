import { useState } from 'react'
import { Button } from '@qualy/ui/button'
import { Nothing } from '@qualy/ui/nothing'
import { Room } from '@qualy/ui/room'
import { useLocale } from '@qualy/web-i18n'
import { ListChecksIcon, PlusIcon } from 'lucide-react'
import { EXAMPLES_LIMIT } from '../../limits.ts'
import type { DraftExample } from '../draft/content.ts'
import { amountOf } from '../language/use-outcomes.ts'
import type { Bench } from '../workbench/bench.ts'
import { EXPECTED, NAME, columnsOf } from './columns.ts'
import { added, changed, copied, pasted, removed, writtenIn } from './edits.ts'
import { ExampleGrid, type GridRow } from './ExampleGrid.tsx'
import { RowActs } from './RowActs.tsx'
import { useRowOrder } from './use-row-order.ts'
import * as m from '#messages'

/** the draft's own examples, in the table they are written in */
export function ExamplesTable({
  bench,
  own = false,
  only,
  notes = false,
  onTry,
  shown,
  onShown,
}: {
  readonly bench: Bench
  /** on a page of their own there is room to say what the source calls each parameter */
  readonly own?: boolean
  /** some of them, by their keys */
  readonly only?: ((key: string) => boolean) | undefined
  readonly notes?: boolean
  /** an example's values taken over by the try, wherever that stands now */
  readonly onTry: (example: DraftExample) => void
  readonly shown?: string | null
  readonly onShown?: () => void
}) {
  const locale = useLocale()
  const { archived, draft, tried, lit } = bench
  const { examples, parameters } = draft.content
  const [held, setHeld] = useState(false)
  const order = useRowOrder(
    examples.map(({ key }) => key),
    tried,
    held,
  )
  const [came, setCame] = useState<string | null>(null)
  const full = examples.length >= EXAMPLES_LIMIT
  const change = (
    next: (now: readonly DraftExample[]) => readonly DraftExample[],
    typing?: string,
  ) => draft.edit(({ examples: now }) => ({ examples: next(now) }), typing)

  const rows = order.flatMap((key): GridRow[] => {
    const index = examples.findIndex((one) => one.key === key)
    const example = examples[index]
    if (example === undefined || only?.(key) === false) return []
    const result = tried.get(key)
    const amount = result?.fresh === true ? amountOf(result.outcome) : undefined
    const adopts =
      !archived &&
      amount !== undefined &&
      (result?.verdict === 'failed' || result?.verdict === 'unexpected')
    return [
      {
        key,
        example,
        index,
        tried: result,
        writable: !archived,
        acts: (
          <RowActs
            onAdopt={
              adopts ? () => change((now) => changed(now, key, { expected: amount })) : undefined
            }
            onTry={() => onTry(example)}
            onCopy={
              archived || full
                ? undefined
                : () => {
                    const [next, copy] = copied(examples, key, (name) =>
                      m.examples_copyOf({ name }),
                    )
                    change(() => next)
                    setCame(copy)
                  }
            }
            onRemove={archived ? undefined : () => change((now) => removed(now, key))}
          />
        ),
      },
    ]
  })

  if (examples.length === 0) {
    return (
      <Room>
        <Nothing
          small={!own}
          fills
          icon={ListChecksIcon}
          title={m.examples_none()}
          says={m.examples_noneHint()}
          data-testid="formula-examples-none"
        >
          {!archived && (
            <Button
              variant="outline"
              data-testid="formula-example-add"
              onClick={() => {
                const [next, key] = added(examples)
                change(() => next)
                setCame(key)
              }}
            >
              <PlusIcon aria-hidden />
              {m.editor_addTest()}
            </Button>
          )}
        </Nothing>
      </Room>
    )
  }
  return (
    <div
      style={{ display: 'contents' }}
      onFocus={() => setHeld(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false)
      }}
    >
      <ExampleGrid
        table={`formula-${bench.formula.id}`}
        parameters={parameters}
        rows={rows}
        lit={lit}
        tall={own}
        notes={notes}
        shown={came ?? shown ?? null}
        onShown={() => {
          if (came === null) onShown?.()
          setCame(null)
        }}
        {...(archived
          ? {}
          : {
              editing: {
                onWrite: (key, column, text) =>
                  change(
                    (now) =>
                      now.map((one) =>
                        one.key === key ? writtenIn(one, column, text, locale) : one,
                      ),
                    `${key}/${typeof column === 'string' ? column : column.key}`,
                  ),
                onPaste: (block, from, listed) =>
                  change((now) =>
                    pasted(now, {
                      block,
                      rows: listed,
                      from,
                      columns: [NAME, ...columnsOf(parameters, locale), EXPECTED],
                      most: EXAMPLES_LIMIT,
                      locale,
                    }),
                  ),
                onUndo: draft.undo,
                onRedo: draft.redo,
                ...(full
                  ? {}
                  : {
                      onAdd: () => {
                        const [next, key] = added(examples)
                        change(() => next)
                        return key
                      },
                    }),
              },
            })}
      />
    </div>
  )
}
