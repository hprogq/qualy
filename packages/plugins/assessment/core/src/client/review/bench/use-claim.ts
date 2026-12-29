import { useCallback, useMemo, useState } from 'react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useList, useLocale } from '@qualy/web-i18n'
import { assessmentApi } from '../../api.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { titleOf } from '../../claims/words.ts'
import type { ReviewPiece } from '../../../surfaces.ts'
import type { OtherClaimDto, ReviewDto } from '../dto.ts'
import type { WordedDecision } from '../decide/worded.ts'
import type { BenchAct } from './acts.ts'
import type { Showing } from './Middle.tsx'
import { papersOf } from './papers.ts'
import { askedOf, type BenchRow, rowsOf, type Version } from './rows.ts'
import { firstFace, type SideFace } from './side.ts'
import { bringDoubt } from './bring.ts'
import { type Doubt, doubtAfter, doubtsOf, wholeOf } from './doubts.ts'
import { type HintSpot, type HintTone, useHints } from './hints.ts'
import { litOf, type Pointed } from './lit.ts'
import { isAgain, markOf, repeatOf } from './repeats.ts'
import { showPaper } from './show-paper.ts'
import { useOthers } from './use-others.ts'
import { usePassing } from './use-passing.ts'
import { whyHere } from './why-here.ts'
import * as m from '#messages'

// One claim on the bench: everything that is read of it, and what the reader
// has open, chosen or half written. Begun again with every claim.

/** the versions it was judged as before, the latest first */
const earlierVersions = (
  review: ReviewDto,
  history: ReturnType<typeof useHistory>,
): readonly (Version & { readonly at: string })[] => {
  if (history === undefined) return []
  const judged = history.rounds
    .filter((round) => round.roundNo < review.roundNo)
    .map((round) => round.revisionId)
  return history.revisions
    .filter((one) => judged.includes(one.id) && one.revisionNo !== review.revision.revisionNo)
    .toSorted((a, b) => b.revisionNo - a.revisionNo)
    .map(({ revisionNo, formConfig, payload, createdAt }) => ({
      revisionNo,
      formConfig,
      payload,
      at: createdAt,
    }))
}

const useHistory = (review: ReviewDto) => {
  const query = useApiQuery(assessmentApi)
  return useQuery(
    query.assessment.getEntryHistory.queryOptions({ params: { entryId: review.entryId } }),
  ).data
}

export const useClaim = ({
  review,
  batchName,
  held,
  offersDuplicate,
  live,
}: {
  review: ReviewDto
  batchName: string
  /** what an approval of it came back with */
  held: WordedDecision | undefined
  /** a refusal for being filed twice is among the reasons on offer */
  offersDuplicate: boolean
  /** the page is woken when something changes */
  live: boolean
}) => {
  const locale = useLocale()
  const listed = useList()
  const when = useWhen()
  const history = useHistory(review)
  // the surroundings come only to whoever may judge or runs the round, who
  // are the ones the person's other claims are for as well
  const others = useOthers(review.id, review.context !== null)
  const passing = usePassing(review, held)
  const papers = useMemo(() => papersOf(review), [review])
  const hints = useHints(review, live)
  const versions = useMemo(() => earlierVersions(review, history), [review, history])

  const [act, setAct] = useState<BenchAct | null>(null)
  /** what a refusal opens on, where something else than its own key opened it */
  const [refusal, setRefusal] = useState<WordedDecision | null>(null)
  const [face, setFace] = useState<SideFace>(() => firstFace(review))
  /** the version it is read against; undefined until the reader has said */
  const [chosen, setChosen] = useState<number | null>()
  const [other, setOther] = useState<OtherClaimDto | null>(null)
  /** it stands beside this one line by line, and not by itself */
  const [comparing, setComparing] = useState(false)
  /** whatever of what it is judged by is read at length, in the order it was opened */
  const [pieces, setPieces] = useState<readonly ReviewPiece[]>([])
  const [reading, setReading] = useState<Showing>('papers')
  /** which one of what it is judged by each thing is, as they are drawn: they are gone through so */
  const [places, setPlaces] = useState<ReadonlyMap<string, number>>(new Map())
  const placed = useCallback(
    (id: string, number: number) =>
      setPlaces((known) => (known.get(id) === number ? known : new Map(known).set(id, number))),
    [],
  )
  /** the hint that was pressed, whose places in the material are lit up */
  const [pointed, setPointed] = useState<Pointed | null>(null)

  // what somebody filed again is read for what they changed: against the
  // version before it, unless the reader has said otherwise
  const versus = chosen === undefined ? (versions[0]?.revisionNo ?? null) : chosen
  const before = versions.find((version) => version.revisionNo === versus) ?? null
  const rows = useMemo(
    () => rowsOf({ review, papers, before, locale }),
    [review, papers, before, locale],
  )
  const asked = useMemo(() => askedOf(review.supplements, papers), [review.supplements, papers])
  const why = useMemo(
    () => whyHere(review, history, listed, (at) => when.moment(Date.parse(at))),
    [review, history, listed, when],
  )
  const lit = useMemo(() => litOf(pointed), [pointed])
  const whole = useMemo(() => wholeOf(hints, papers), [hints, papers])
  const doubts = useMemo(
    () =>
      doubtsOf(
        hints,
        rows.map(({ key }) => key),
        whole,
        places,
      ),
    [hints, rows, whole, places],
  )
  /** lights places of the material up, and brings the first of them into sight */
  const point = (key: string, spots: readonly HintSpot[], tone: HintTone) => {
    const [first] = spots
    const paper = papers.find(({ id }) => id === first?.attachmentId)
    setPointed({ key, spots, tone })
    if (paper === undefined) return
    setReading('papers')
    showPaper(paper.n, 'papers', first!.place)
  }
  const openOther = (entryId: string) => {
    const repeat = repeatOf(hints, entryId)
    // one that is said to be this one again may stand far down the list, unread as yet
    const claim = others.find(entryId) ?? repeat?.claim
    if (claim === undefined) return
    setOther(claim)
    // where it may be the same thing again the two are read against each other
    setComparing(markOf(claim, repeat)?.due != null)
    setReading('other')
  }
  /** goes to one of the things to look at: where it is said, and where it stands in the material */
  const goTo = (doubt: Doubt) => {
    if (doubt.at === 'basis') setFace('basis')
    point(doubt.key, doubt.spots, 'odd')
    bringDoubt(doubt.key)
  }
  const openAct = (next: BenchAct | null) => {
    setRefusal(null)
    setAct(next)
  }
  return {
    history,
    others,
    passing,
    papers,
    /** what somebody who looked at the material before has to say of it; null for nothing */
    hints,
    lit,
    point,
    placed,
    /** what is wrong with the material or with the claim itself, and belongs to no field */
    whole,
    /** all there is to look at, and which of it the reader is at */
    doubts,
    at: pointed?.key ?? null,
    goTo,
    /** to the next of them, or to the one before */
    walk: (by: 1 | -1): Doubt | undefined => {
      const next = doubtAfter(doubts, pointed?.key ?? null, by)
      if (next !== undefined) goTo(next)
      return next
    },
    rows,
    /** what was handed in later, when more was asked for */
    asked,
    /** why it stands here again, or here at all */
    why,
    comparison:
      versions.length === 0
        ? null
        : {
            versions,
            versus: before === null ? null : versus,
            changed: rows.filter(({ was }) => was !== null).length,
            choose: setChosen,
          },
    /** against the version before it, or against none */
    compare: () => setChosen(before === null ? (versions[0]?.revisionNo ?? null) : null),
    act,
    openAct,
    /** its key opens the window of an act, and shuts it again */
    toggleAct: (next: BenchAct) => openAct(act === next ? null : next),
    refusal,
    /** a refusal for having been filed twice, naming the other one; none where that is no reason here */
    refuseAsDuplicate:
      offersDuplicate && other !== null && review.actions.reject.state === 'available'
        ? () => {
            setRefusal({
              reasonId: 'duplicate',
              comment: m.bench_sameAs({
                batch: other.batch?.name ?? batchName,
                item: other.itemTitle,
                title: titleOf(other.name, other.itemTitle),
                state: other.state,
              }),
            })
            setAct('reject')
          }
        : undefined,
    face,
    setFace,
    other:
      other === null
        ? null
        : {
            claim: other,
            name: titleOf(other.name, other.itemTitle),
            repeat: repeatOf(hints, other.entryId),
            comparing,
            onCompare: setComparing,
            /** the files of this claim that came with that one as well */
            sharedFiles: new Set(
              [...others.sharing].flatMap(([id, entries]) =>
                entries.includes(other.entryId) ? [id] : [],
              ),
            ),
          },
    openOther,
    shutOther: () => {
      setOther(null)
      setReading('papers')
    },
    pieces,
    openPiece: (next: ReviewPiece) => {
      setPieces(pieces.some(({ key }) => key === next.key) ? pieces : [...pieces, next])
      setReading({ piece: next.key })
    },
    shutPiece: (key: string) => {
      setPieces(pieces.filter((one) => one.key !== key))
      if (typeof reading !== 'string' && reading.piece === key) setReading('papers')
    },
    /** the piece in front, if one is */
    front: typeof reading === 'string' ? null : reading.piece,
    reading,
    setReading,
    /** one of the others may be this one again: somebody says so, or came to it with the same file */
    again: others.sharing.size > 0 || (hints?.repeats ?? []).some(isAgain),
    /** which of the others came with a file of this row */
    sharedWith: (row: BenchRow): readonly string[] => [
      ...new Set((row.papers ?? []).flatMap(({ id }) => others.sharing.get(id) ?? [])),
    ],
  }
}

export type OpenClaim = ReturnType<typeof useClaim>
