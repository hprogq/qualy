import { Suspense, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PencilIcon, PlusIcon } from 'lucide-react'
import type { ReviewBasisContext } from '@qualy/plugin-assessment/surfaces'
import { Button } from '@qualy/ui/button'
import { useLingering } from '@qualy/ui/use-lingering'
import { Seek } from '@qualy/web-table/seek'
import { useWhen } from '@qualy/web-runtime/when'
import { AiKey, Sparkle } from '../kit/Sparkle.tsx'
import { Tag } from '../kit/Tag.tsx'
import { kindWords } from '../points/point-words.ts'
import { PointForm } from '../points/PointForm.tsx'
import {
  type Point,
  type PointList,
  POINTS_MOST,
  type PointWish,
  usePointSaving,
} from '../points/use-points.ts'
import { DraftPoints } from '../question/windows/index.ts'
import { benchStyles as styles } from './bench-styles.ts'
import { dueFirst, type Found, pointId, wordsForUse } from './points-by-use.ts'
import type { ClaimBasis } from './use-claim-basis.ts'
import * as m from '#messages'

const wishOf = ({ id, kind, text }: Point): PointWish => ({ id, kind, text })

function Row({
  point,
  found,
  onChange,
}: {
  readonly point: Point
  readonly found: Found
  /** missing for one that is changed elsewhere */
  readonly onChange?: (() => void) | undefined
}) {
  const when = useWhen()
  const use = found.get(pointId(point))?.use
  return (
    <li data-testid="claim-point" {...stylex.props(styles.row)}>
      <div>
        <span {...stylex.props(styles.text)}>{point.text}</span>
        <div {...stylex.props(styles.under)}>
          <Tag>{kindWords(point.kind)}</Tag>
          {use !== undefined && (
            <span {...stylex.props(styles.came, use === 'unmet' && styles.odd)}>
              <Sparkle size={13} says={false} />
              {wordsForUse(use)}
            </span>
          )}
          {point.changedBy !== null && <span>{point.changedBy}</span>}
          <span>{when.day(Date.parse(point.changedAt))}</span>
        </div>
      </div>
      {onChange !== undefined && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.point_changeOf({ text: point.text })}
          title={m.point_changeHint()}
          onClick={onChange}
          className={stylex.props(styles.pen).className}
        >
          <PencilIcon aria-hidden {...stylex.props(styles.glyph)} />
        </Button>
      )}
    </li>
  )
}

/** the points of the question itself, changed where they stand by whoever runs the round */
function OwnPoints({
  batchId,
  itemId,
  list,
  found,
  find,
  manages,
  adding,
  onAdded,
}: {
  readonly batchId: string
  readonly itemId: string
  readonly list: PointList
  readonly found: Found
  readonly find: string
  readonly manages: boolean
  readonly adding: boolean
  readonly onAdded: () => void
}) {
  const saving = usePointSaving(batchId, itemId, list)
  const [open, setOpen] = useState<string | null>(null)
  const { points } = list
  const put = (wishes: readonly PointWish[], done: () => void) =>
    saving.mutate(wishes, { onSuccess: done })
  return (
    <>
      {adding && (
        <PointForm
          act={m.point_add()}
          busy={saving.isPending}
          onSave={(point) => put([point, ...points.map(wishOf)], onAdded)}
          onClose={onAdded}
        />
      )}
      <ul {...stylex.props(styles.list)}>
        {dueFirst(points, found)
          .filter(({ text }) => text.includes(find))
          .map((point) =>
            point.id === open ? (
              <li key={point.id}>
                <PointForm
                  point={wishOf(point)}
                  act={m.common_save()}
                  busy={saving.isPending}
                  onSave={(changed) =>
                    put(
                      points.map((one) => (one.id === point.id ? changed : wishOf(one))),
                      () => setOpen(null),
                    )
                  }
                  onRemove={() =>
                    put(points.filter(({ id }) => id !== point.id).map(wishOf), () => setOpen(null))
                  }
                  onClose={() => setOpen(null)}
                />
              </li>
            ) : (
              <Row
                key={point.id}
                point={point}
                found={found}
                onChange={manages ? () => setOpen(point.id) : undefined}
              />
            ),
          )}
      </ul>
    </>
  )
}

/** all the points a claim is judged by, those of its question first */
export function ClaimPoints({
  context,
  basis,
  first,
  onBack,
}: {
  readonly context: ReviewBasisContext
  readonly basis: ClaimBasis
  /** it opens on one being written */
  readonly first: 'list' | 'adding'
  readonly onBack: () => void
}) {
  const { batchId, item, found, page } = context
  const { manages, assisted, points } = basis
  const { question, round } = points
  const [find, setFind] = useState('')
  const [adding, setAdding] = useState(first === 'adding')
  const [drafting, setDrafting] = useState(false)
  const [turn, setTurn] = useState(0)
  const drafts = useLingering(drafting ? true : null)
  const saving = usePointSaving(batchId, item.id, question)
  const many = question.points.length + round.points.length
  const mayAdd = manages && question.points.length < POINTS_MOST
  const shared = dueFirst(round.points, found).filter(({ text }) => text.includes(find))
  const own = question.points.filter(({ text }) => text.includes(find))
  return page({
    name: m.points_title(),
    note: m.points_many({ count: many }),
    onBack,
    tools: mayAdd && (
      <>
        {assisted && (
          <AiKey
            onClick={() => {
              setTurn((count) => count + 1)
              setDrafting(true)
            }}
          >
            {m.points_draft()}
          </AiKey>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={adding}
          onClick={() => setAdding(true)}
          data-testid="claim-point-add"
          className={stylex.props(styles.add).className}
        >
          <PlusIcon aria-hidden />
          {m.point_add()}
        </Button>
      </>
    ),
    head: many > 0 && <Seek whole label={m.points_find()} sought={find} onSeek={setFind} />,
    children: (
      <>
        {(own.length > 0 || adding) && (
          <section>
            <h4 {...stylex.props(styles.group)}>
              {m.claim_ownPoints()}
              <span {...stylex.props(styles.groupMany)}>{question.points.length}</span>
            </h4>
            <OwnPoints
              batchId={batchId}
              itemId={item.id}
              list={question}
              found={found}
              find={find}
              manages={manages}
              adding={adding}
              onAdded={() => setAdding(false)}
            />
          </section>
        )}
        {shared.length > 0 && (
          <section>
            <h4 {...stylex.props(styles.group)}>
              {m.claim_allPoints()}
              <span {...stylex.props(styles.groupMany)}>{round.points.length}</span>
              {manages && <span {...stylex.props(styles.kept)}>{m.claim_keptInSettings()}</span>}
            </h4>
            <ul {...stylex.props(styles.list)}>
              {shared.map((point) => (
                <Row key={point.id} point={point} found={found} />
              ))}
            </ul>
          </section>
        )}
        {own.length + shared.length === 0 && !adding && (
          <p {...stylex.props(styles.quiet)}>
            {find === '' ? m.claim_noPoints() : m.claim_noneFound()}
          </p>
        )}
        {drafts !== null && (
          <Suspense fallback={null}>
            <DraftPoints
              key={turn}
              open={drafting}
              batchId={batchId}
              question={{ itemId: item.id }}
              rule={null}
              clauseIds={basis.clauses.map(({ id }) => id)}
              known={question.points.map(({ text }) => text)}
              room={POINTS_MOST - question.points.length}
              onTake={(taken) => saving.mutate([...question.points.map(wishOf), ...taken])}
              onClose={() => setDrafting(false)}
            />
          </Suspense>
        )}
      </>
    ),
  })
}
