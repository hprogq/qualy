import { useCallback, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FileQuestionIcon } from 'lucide-react'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { HandWaits } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { basisApi } from '../api.ts'
import { clauseName } from '../charter/clause-names.ts'
import { Tag } from '../kit/Tag.tsx'
import { kindWords } from '../points/point-words.ts'
import { type PointList, POINTS_MOST, usePointSaving } from '../points/use-points.ts'
import { refusalWords } from '../words/refusal-words.ts'
import type { Given } from './given.ts'
import { useOnce } from './use-once.ts'
import * as m from '#messages'

// The points that follow from what a question goes by, as a model drafts
// them, each with the clause it is taken from; and what nothing it goes by
// says, which somebody has to settle and no model does.

const styles = stylex.create({
  list: { margin: 0, marginInline: -24, padding: 0, listStyle: 'none', fontSize: 14 },
  one: {
    display: 'grid',
    gridTemplateColumns: '18px minmax(0, 1fr) auto',
    columnGap: 12,
    paddingBlock: 12,
    paddingInline: { default: 24, [breakpoints.phone]: 20 },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    lineHeight: '22px',
    cursor: 'pointer',
  },
  tick: { display: 'grid', height: 22, placeItems: 'center' },
  text: { display: 'block', textWrap: 'pretty', overflowWrap: 'anywhere' },
  from: { display: 'block', fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  odd: { color: tokens.warningForeground },
  head: {
    margin: 0,
    marginBlock: '20px 6px',
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 600,
  },
  open: { margin: 0, padding: 0, listStyle: 'none', fontSize: 14, lineHeight: '22px' },
  question: { paddingBlock: 5 },
})

type Drafted = ApiResult<typeof basisApi, 'assessmentBasis', 'proposeReviewPoints'>

const fromWords = (from: Drafted['points'][number]['from']): string =>
  from
    .map((clause) => m.quotedClause({ title: clause.charter, name: clauseName(clause) }))
    .join(m.words_and())

export function DraftPoints({
  batchId,
  item,
  list,
  onClose,
}: Pick<Given, 'batchId' | 'item'> & {
  readonly list: PointList
  readonly onClose: () => void
}) {
  const { assessmentBasis } = useApi(basisApi)
  const [drafted, setDrafted] = useState<Drafted | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set())
  const saving = usePointSaving(batchId, item.id, list)
  const { mutate } = useApiMutation({
    mutationFn: () => assessmentBasis.proposeReviewPoints({ params: { batchId, itemId: item.id } }),
    onMutate: () => setRefused(null),
    onSuccess: (found) => {
      setDrafted(found)
      // one with a number none of the clauses has is not taken by itself
      setLeft(new Set(found.points.flatMap(({ odd }, at) => (odd ? [at] : []))))
    },
    onError: (error) => setRefused(refusalWords(error)),
  })
  const ask = useCallback(() => mutate(), [mutate])
  useOnce(true, ask)
  const room = POINTS_MOST - list.points.length
  const taken = (drafted?.points ?? []).filter((_, at) => !left.has(at)).slice(0, room)
  return (
    <FormDialog
      open
      size="large"
      restfulFocus
      title={m.draft_title()}
      description={m.draft_says({ title: item.title })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            data-testid="draft-points-take"
            disabled={taken.length === 0 || saving.isPending}
            onClick={() =>
              saving.mutate(
                [
                  ...list.points.map(({ id, kind, text }) => ({ id, kind, text })),
                  ...taken.map(({ kind, text }) => ({ kind, text })),
                ],
                { onSuccess: onClose },
              )
            }
          >
            {m.draft_go({ count: taken.length })}
          </Button>
        </>
      }
    >
      {refused !== null ? (
        <Nothing small icon={FileQuestionIcon} title={refused}>
          <Button variant="outline" onClick={ask}>
            {m.pick_again()}
          </Button>
        </Nothing>
      ) : drafted === null ? (
        <HandWaits rows={5} end={false} />
      ) : (
        <>
          {drafted.points.length === 0 ? (
            <Nothing
              small
              icon={FileQuestionIcon}
              title={m.draft_none()}
              says={m.draft_noneHint()}
            />
          ) : (
            <ul {...stylex.props(styles.list)}>
              {drafted.points.map(({ kind, text, from, odd }, at) => (
                <li key={at}>
                  <label data-testid="draft-point" {...stylex.props(styles.one)}>
                    <span {...stylex.props(styles.tick)}>
                      <Checkbox
                        checked={!left.has(at)}
                        onCheckedChange={(on) =>
                          setLeft((held) => {
                            const next = new Set(held)
                            if (on) next.delete(at)
                            else next.add(at)
                            return next
                          })
                        }
                      />
                    </span>
                    <span>
                      <span {...stylex.props(styles.text)}>{text}</span>
                      <span {...stylex.props(styles.from)}>
                        {from.length === 0 ? m.draft_fromRule() : fromWords(from)}
                      </span>
                      {odd && (
                        <span {...stylex.props(styles.from, styles.odd)}>{m.drafts_odd()}</span>
                      )}
                    </span>
                    <span>
                      <Tag>{kindWords(kind)}</Tag>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {drafted.questions.length > 0 && (
            <section>
              <h3 {...stylex.props(styles.head)}>{m.draft_open()}</h3>
              <ul {...stylex.props(styles.open)}>
                {drafted.questions.map(({ about, why }) => (
                  <li key={about} {...stylex.props(styles.question)}>
                    {about}
                    <span {...stylex.props(styles.from)}>{why}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </FormDialog>
  )
}
