import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, CircleAlertIcon } from 'lucide-react'
import { isUseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useApiMutation, useRunApi } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { PickList } from '@qualy/ui/screen'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'

import type { BatchReadOnly } from '../../errors.ts'
import { assessmentApi } from '../api.ts'
import { whyNotPublished, type PublishFailure } from './editor/refusals.ts'
import type { UnpublishedQuestion, UnpublishedSection } from './structure.ts'
import * as m from '#messages'

// Several questions put to use together, by somebody who has been through
// them: a paper drafted in one go, or written down over an afternoon.
//
// They go one after another in the order the paper reads, each on its own
// merits. What cannot be published does not hold up the rest; it stays here
// with why, and the way to it. A question with changes nobody has saved is
// left out until somebody says otherwise, since what would be put to use is
// not what they last wrote.

const styles = stylex.create({
  lists: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 12 },
  warning: { color: tokens.warningForeground },
  refused: {
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
  },
  refusedHead: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingInline: 12,
    paddingBlock: 8,
    fontSize: 13.5,
    fontWeight: 600,
  },
  mark: { width: 15, height: 15, flexShrink: 0, color: tokens.danger },
  refusedRow: {
    display: 'flex',
    width: '100%',
    alignItems: 'center',
    gap: 12,
    paddingInline: 12,
    paddingBlock: 9,
    borderWidth: 0,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    fontFamily: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, transparent)`,
    },
    cursor: 'pointer',
  },
  refusedWords: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    gap: 2,
    fontSize: 13.5,
    overflowWrap: 'anywhere',
  },
  why: { fontSize: 12, color: tokens.mutedForeground },
  go: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 3,
    fontSize: 12.5,
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
  goIcon: { width: 12, height: 12 },
})

/** what somebody should know about a question before it is put to use */
const caveatOf = ({ unsaved, reach }: UnpublishedQuestion): string | undefined => {
  if (unsaved) return m.items_publishSavedOnly()
  if (reach === undefined) return undefined
  return (
    reach.route === 'normal' ? m.items_structureReachNormal : m.items_structureReachEscalation
  )({ count: reach.count })
}

export function PublishDialog({
  open,
  sections,
  seenAtOnce,
  onOpenQuestion,
  onChanged,
  onClose,
}: {
  /** false while it animates shut; it keeps drawing what it was showing */
  open: boolean
  /** what waited to be put to use when this was asked for, in the order it is published */
  sections: readonly UnpublishedSection[]
  /** the round is under way, so whoever takes part sees a question as it is published */
  seenAtOnce: boolean
  onOpenQuestion: (itemId: string) => void
  /** read the round again */
  onChanged: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const questions = sections.flatMap((section) => section.questions)
  const [chosen, setChosen] = useState<readonly string[]>(() =>
    questions.filter((one) => !one.unsaved).map((one) => one.id),
  )
  /** how far the run under way has come */
  const [at, setAt] = useState(0)
  const [published, setPublished] = useState<ReadonlySet<string>>(() => new Set())
  /** why each of the last run that is still here is still here */
  const [refused, setRefused] = useState<ReadonlyMap<string, string>>(() => new Map())

  // Answers how many of those asked for were refused. What stops all of them
  // - no connection, a round closed meanwhile - ends the run instead.
  const publish = useApiMutation<number, BatchReadOnly, readonly string[]>({
    mutationFn: async (itemIds) => {
      let left = 0
      for (const [index, itemId] of itemIds.entries()) {
        setAt(index + 1)
        try {
          await run(
            api.assessment.setItemStatus({ params: { itemId }, payload: { status: 'active' } }),
          )
          setPublished((was) => new Set(was).add(itemId))
        } catch (error) {
          const failure = error as PublishFailure
          if (!isUseCaseApiFailure(failure) || failure._tag === 'ASSESSMENT_BATCH_READ_ONLY') {
            throw error
          }
          left += 1
          setRefused((was) => new Map(was).set(itemId, whyNotPublished(failure)))
        }
      }
      return left
    },
    onMutate: () => setRefused(new Map()),
    onSuccess: (left, itemIds) => {
      if (left > 0) return
      toast.success(m.items_publishedCount({ count: itemIds.length }))
      onClose()
    },
    onError: () => {
      toast.error(m.error_batchReadOnly())
      onClose()
    },
    onSettled: () => void onChanged(),
  })
  const running = publish.isPending
  const asked = publish.variables ?? []
  const next = questions
    .map((one) => one.id)
    .filter((id) => chosen.includes(id) && !published.has(id))

  // A question keeps its place for as long as its run lasts, and while a run
  // that left nothing behind is closing; after one that did, what has been
  // published makes way for what has not.
  const settling = running || publish.data === 0
  const listed = sections.flatMap((section) => {
    const here = section.questions.filter(
      ({ id }) => !published.has(id) || (settling && asked.includes(id)),
    )
    return here.length === 0 ? [] : [{ ...section, questions: here }]
  })

  return (
    <FormDialog
      open={open}
      size="medium"
      restfulFocus
      title={m.items_publishMany()}
      description={(seenAtOnce ? m.items_publishManyNow : m.items_publishManyLater)()}
      onClose={() => {
        // what is being published goes on whether or not anybody watches
        if (!running) onClose()
      }}
      footer={
        <>
          <Button variant="outline" disabled={running} onClick={onClose}>
            {(published.size > 0 ? commonMessages.action_close : commonMessages.action_cancel)()}
          </Button>
          <Button
            data-testid="publish-many"
            disabled={running || next.length === 0}
            onClick={() => publish.mutate(next)}
          >
            {running
              ? m.items_publishingCount({ at, total: asked.length })
              : m.items_publishCount({ count: next.length })}
          </Button>
        </>
      }
    >
      <div {...stylex.props(styles.lists)} data-testid="publish-lists">
        {!running && refused.size > 0 && (
          <div
            role="alert"
            data-testid="publish-refused"
            data-count={refused.size}
            {...stylex.props(styles.refused)}
          >
            <span {...stylex.props(styles.refusedHead)}>
              <CircleAlertIcon aria-hidden {...stylex.props(styles.mark)} />
              {asked.length === refused.size
                ? m.items_publishRefused({ count: refused.size })
                : m.items_publishRefusedSome({
                    done: asked.length - refused.size,
                    count: refused.size,
                  })}
            </span>
            {questions.map(({ id, title }) => {
              const why = refused.get(id)
              return why === undefined ? null : (
                <button
                  key={id}
                  type="button"
                  data-testid="publish-refused-row"
                  {...stylex.props(styles.refusedRow)}
                  onClick={() => onOpenQuestion(id)}
                >
                  <span {...stylex.props(styles.refusedWords)}>
                    {title}
                    <span {...stylex.props(styles.why)}>{why}</span>
                  </span>
                  <span {...stylex.props(styles.go)}>
                    {m.items_go()}
                    <ChevronRightIcon aria-hidden {...stylex.props(styles.goIcon)} />
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {listed.map((section) => (
          <PickList
            key={section.id}
            title={section.title}
            count={m.phase_scopePicked({
              count: section.questions.filter((one) => chosen.includes(one.id)).length,
              total: section.questions.length,
            })}
            toggleAllLabel={m.phase_scopeSelectAll()}
            options={section.questions.map((one) => {
              const caveat = caveatOf(one)
              return {
                value: one.id,
                label: one.title,
                ...(caveat === undefined
                  ? {}
                  : { detail: <span {...stylex.props(styles.warning)}>{caveat}</span> }),
                ...(published.has(one.id) ? { note: m.items_structureStatusLive() } : {}),
              }
            })}
            selected={chosen}
            onChange={setChosen}
            disabled={running}
          />
        ))}
      </div>
    </FormDialog>
  )
}
