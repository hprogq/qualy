'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  LoadFailure,
  ScreenFill,
  UiSlot,
  useLeaveGuard,
  useLoadFailure,
  type OpenPlace,
} from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Folio, FolioSheet } from '@qualy/ui/folio'
import { FreshPage } from '@qualy/ui/fresh-page'
import { Nothing } from '@qualy/ui/nothing'
import { Sheets } from '@qualy/ui/sheets'
import { useLingering } from '@qualy/ui/use-lingering'
import { isProposed } from '@qualy/ui-contract'
import {
  type ProposedQuestion,
  questionMakingSlot,
  type QuestionReviewContext,
  questionReviewSlot,
} from '../../surfaces.ts'
import { BatchScreen } from '../batch/BatchScreen.tsx'
import { useStepInto } from '../contents/use-step-into.ts'
import type { BatchDto } from '../phase/model.ts'
import { useLayersAhead } from '../use-layers-ahead.ts'
import type { SetupPanel } from './place.ts'
import { addressOf, draftKey, itemKey, itemsOf } from './question-keys.ts'
import { AllSheet } from './paper/AllSheet.tsx'
import type { Ask, PaperAsk } from './paper/asks.ts'
import { Held } from './paper/CarryLine.tsx'
import { GroupSheet } from './paper/GroupSheet.tsx'
import { pathOf } from './paper/path-of.ts'
import { fetchWindows, PaperWindows } from './paper/layers.ts'
import { PaperContents } from './paper/PaperContents.tsx'
import { PaperHand, RecordHand } from './paper/PaperHand.tsx'
import { PaperOutline } from './paper/PaperOutline.tsx'
import { RecordSheet } from './paper/RecordSheet.tsx'
import { RowWays } from './paper/RowWays.tsx'
import { useCarry } from './paper/use-carry.ts'
import { ProposedHand } from './question/ProposedHand.tsx'
import { ProposedSheet } from './question/ProposedSheet.tsx'
import { usePaperEdits } from './paper/use-edits.ts'
import { useFolds } from './paper/use-folds.ts'
import { type PaperWork, usePaper } from './paper/use-paper.ts'
import { usePress } from './paper/use-press.ts'
import { fetchPreview } from './preview/layers.ts'
import { usePreview } from './preview/use-preview.ts'
import { QuestionHand } from './question/QuestionHand.tsx'
import { QuestionPreview } from './question/QuestionPreview.tsx'
import { QuestionSheet } from './question/QuestionSheet.tsx'
import { usePaperGo, usePaperPlace } from './use-place.ts'
import { fetchSetup, SetupPage } from './setup/layers.ts'
import * as m from '#messages'

// The questions of a round, for whoever runs it: the whole paper with every
// group and question in it, one group, one question to be read, and what was
// changed about any of them. A question is set up on pages of its own.
//
// Which of them is open is in the address, so a reload, a shared link and the
// browser's own back key all land where the reader was. What is typed into a
// question is kept for as long as the page is open, whichever is looked at;
// only leaving the page asks what is to become of it.

const styles = stylex.create({
  fill: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
})

/** what is gone on to from the paper, and what opens over it: brought while nobody waits for it */
const fetchLater = () => Promise.all([fetchWindows(), fetchPreview(), fetchSetup()])

/** the round itself gone: nothing under it is there to read again */
const BATCH_MISSING = 'ASSESSMENT_BATCH_NOT_FOUND'

export default function ItemSettingsPage() {
  // from a tablet up the contents and the sheet scroll each in their own
  // place and the window never does; on a phone it is a page like any other
  return (
    <>
      <ScreenFill />
      <BatchScreen title={m.items_tab()} chrome="none" requires="manage">
        {(batch) => <Paper key={batch.id} batch={batch} />}
      </BatchScreen>
    </>
  )
}

function Paper({ batch }: { batch: BatchDto }) {
  const failures = useLoadFailure()
  const work = usePaper(batch)
  const go = usePaperGo()
  const place = usePaperPlace()
  const { pending, failed, compositions, tree } = work

  // ---- what is asked over the pages ----------------------------------------
  const [asked, setAsked] = useState<PaperAsk | null>(null)
  // what is asked goes away with its words still on it
  const shown = useLingering(asked)
  const [turn, setTurn] = useState(0)
  const ask = useCallback<Ask>((next) => {
    // each asking begins anew, whatever the one before it was told
    setTurn((count) => count + 1)
    setAsked(next)
  }, [])

  const edits = usePaperEdits(work, ask, (itemId) => {
    compositions.drop(itemKey(itemId))
    // nothing is left there to go back to
    if (openedIs(itemId)) go.toAll('all', 'replace')
  })
  const openedIs = (id: string) =>
    (place.view === 'question' && place.itemId === id) ||
    (place.view === 'setup' && place.question === id) ||
    (place.view === 'group' && place.groupId === id)

  const folds = useFolds(batch.id)
  const press = usePress()
  const carry = useCarry(edits.accepts, edits.lay)
  const mayCarry = work.closed ? undefined : carry
  // what was looked for is still there when the reader comes back to the list
  const [find, setFind] = useState('')
  const inside = place.view !== 'all'
  const step = useStepInto(inside)
  const preview = usePreview()

  // whatever is opened is seen among the contents, in groups that were folded
  const { unfold } = folds
  const lies =
    place.view === 'question'
      ? tree.questions.find(({ id }) => id === place.itemId)?.groupId
      : place.view === 'group'
        ? tree.groupOf(place.groupId)?.parentGroupId
        : undefined
  useEffect(() => {
    if (lies != null) unfold(pathOf(tree, lies).map(({ id }) => id))
    // once for each that is opened: folding it away afterwards is the reader's
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lies, unfold])

  const opened =
    place.view === 'question' ? work.items.find(({ id }) => id === place.itemId) : undefined

  // A question somebody proposes is on its page for as long as they bring it.
  // Once they do not any more, and nobody has made it their own, its page is
  // over, and the round's questions are there again.
  const [brought, setBrought] = useState<ProposedQuestion | null>(null)
  const bring = useCallback((proposed: ProposedQuestion) => {
    setBrought(proposed)
    return () => setBrought((was) => (was === proposed ? null : was))
  }, [])
  const wanted =
    place.view === 'proposed'
      ? place.id
      : place.view === 'setup' && isProposed(addressOf(place.question))
        ? addressOf(place.question)
        : null
  const composing = wanted !== null && compositions.unsaved.has(draftKey(wanted))
  // the next of several is drawn at once, and its address follows
  const proposed = wanted === null ? null : brought
  const wasThere = useRef(false)
  const { toAll, toSetup } = go
  useEffect(() => {
    // what was written into it is gone on with where that was
    if (place.view === 'proposed' && composing)
      toSetup(draftKey(place.id), 'home', { history: 'replace' })
    else if (wanted !== null && brought === null && !composing && wasThere.current)
      toAll('all', 'replace')
    wasThere.current = wanted !== null && (wasThere.current || brought !== null)
  }, [place, wanted, composing, brought, toAll, toSetup])

  // A change somebody proposes is read over where the question is set up,
  // which is where it leads from the page the question is read on. One that
  // was there already is over once its reader is back from there.
  const openedId = opened?.id ?? null
  const [readOver] = useState(() => new WeakSet<object>())
  const batchId = batch.id
  const reviewed = useMemo(
    (): QuestionReviewContext => ({
      batchId,
      itemId: openedId,
      propose: ({ question: { config }, onEnd }) => {
        if (openedId === null || readOver.has(config)) onEnd('left')
        else toSetup(openedId, 'versions', { history: 'replace' })
        return () => {}
      },
      bring,
    }),
    [batchId, openedId, toSetup, readOver, bring],
  )

  const windows = useLayersAhead(!pending && failed === null, fetchLater, asked !== null)
  /** a question that is read, with what reading it takes */
  const read =
    opened === undefined || work.options === undefined
      ? null
      : { work, go, ask, edits, item: opened, options: work.options }

  /** one that is only proposed, with what reading it takes */
  const readProposed =
    place.view !== 'proposed' || proposed === null || work.options === undefined || composing
      ? null
      : {
          ...{ work, ask, proposed, options: work.options },
          onSetup: (panel?: SetupPanel) => toSetup(draftKey(proposed.id), panel),
        }

  const sheet = () => {
    if (readProposed !== null)
      return <ProposedSheet key={readProposed.proposed.id} {...readProposed} />
    if (tree.root === undefined) return <Start work={work} ask={ask} />
    if (place.view === 'record') return <RecordSheet work={work} press={press} />
    if (place.view === 'question')
      return read === null ? (
        <Missing batchId={batch.id} of="question" />
      ) : (
        <QuestionSheet key={read.item.id} preview={preview} {...read} />
      )
    if (place.view === 'group') {
      const group = tree.groupOf(place.groupId)
      return group === undefined ? (
        <Missing batchId={batch.id} of="group" />
      ) : (
        <GroupSheet
          key={group.id}
          group={group}
          carry={mayCarry}
          {...{ work, go, ask, folds, press }}
        />
      )
    }
    return (
      <AllSheet
        tab={place.view === 'all' ? place.tab : 'all'}
        carry={mayCarry}
        onFind={setFind}
        {...{ work, go, ask, folds, press, find }}
      />
    )
  }

  const pages =
    place.view === 'setup' ? (
      <SetupPage
        meanwhile={<PaperOutline place={place} quiet />}
        question={place.question}
        panel={place.panel}
        into={place.into}
        {...{ work, go, ask, edits, preview, readOver, bring }}
        proposed={proposed}
      />
    ) : (
      // back from where a question is set up, all of it is there again at once
      <FreshPage>
        <AtWidth from={768}>
          <Sheets
            beside="wide"
            side={
              read !== null &&
              preview.open === true && (
                <QuestionPreview
                  key={read.item.id}
                  work={work}
                  item={read.item}
                  options={read.options}
                  desk={preview}
                />
              )
            }
          >
            <Folio
              opened={
                place.view === 'group'
                  ? place.groupId
                  : place.view === 'question'
                    ? place.itemId
                    : place.view
              }
              label={m.paper_contents()}
              {...(tree.root === undefined
                ? {}
                : {
                    contents: <PaperContents carry={mayCarry} {...{ work, go, place, folds }} />,
                  })}
            >
              {sheet()}
            </Folio>
          </Sheets>
        </AtWidth>
        <AtWidth below={768}>
          <Folio opened={place.view} label={m.items_tab()}>
            {readProposed !== null ? (
              <ProposedHand key={readProposed.proposed.id} onBack={step.back} {...readProposed} />
            ) : tree.root === undefined ? (
              <Start work={work} ask={ask} />
            ) : place.view === 'record' ? (
              <RecordHand work={work} press={press} onBack={step.back} />
            ) : place.view === 'question' ? (
              read === null ? (
                <Missing batchId={batch.id} of="question" />
              ) : (
                <>
                  <QuestionHand key={read.item.id} preview={preview} onBack={step.back} {...read} />
                  <QuestionPreview
                    hand
                    key={`${read.item.id} preview`}
                    work={work}
                    item={read.item}
                    options={read.options}
                    desk={preview}
                  />
                </>
              )
            ) : (
              <PaperHand
                tab={place.view === 'all' ? place.tab : 'all'}
                onFind={setFind}
                onOpen={(question) => {
                  step.into()
                  if (question.item === null)
                    go.toSetup(question.key, 'home', { into: question.groupId })
                  else go.toQuestion(question.id)
                }}
                {...{ work, go, ask, find }}
              />
            )}
          </Folio>
        </AtWidth>
      </FreshPage>
    )

  return (
    <AsyncSection
      pending={pending && failed === null}
      error={failed === null ? null : failures.of(failed, { missing: [BATCH_MISSING] })}
      retrying={work.retrying}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={work.retry}
      skeleton={<PaperOutline place={place} quiet />}
      xstyle={styles.fill}
    >
      {pages}
      {place.view !== 'setup' && <UiSlot token={questionReviewSlot} context={reviewed} />}
      <RowWays {...{ work, go, ask, edits, press }} />
      <Held carry={carry} />
      <Suspense fallback={null}>
        {windows && shown !== null && (
          <PaperWindows
            key={turn}
            open={asked !== null}
            ask={shown}
            onClose={() => setAsked(null)}
            onGroupGone={(id) => {
              if (openedIs(id)) go.toAll('all', 'replace')
            }}
            {...{ work, go, edits }}
          />
        )}
      </Suspense>
      {/* on its own pages a question asks for itself, and may be saved on the way out */}
      {place.view !== 'setup' && compositions.unsaved.size > 0 && (
        <KeepUnsaved holds={itemsOf(compositions.unsaved.keys())} />
      )}
    </AsyncSection>
  )
}

/** a round nobody has set a paper for: what it is worth comes before anything that counts in it */
function Start({ work, ask }: { work: PaperWork; ask: Ask }) {
  return (
    <FolioSheet label={m.items_tab()} alone>
      <Nothing
        fills
        headingLevel={2}
        title={work.closed ? m.items_structureNothing() : m.items_paperStartTitle()}
        {...(work.closed ? {} : { says: m.items_paperStartHint() })}
      >
        {!work.closed && (
          <>
            <Button data-testid="paper-start" onClick={() => ask({ kind: 'paper', group: null })}>
              {m.items_paperStartGuided()}
            </Button>
            <UiSlot
              token={questionMakingSlot}
              context={{
                batch: { id: work.batchId, name: work.batch.name },
                draw: ({ action, run }) => (
                  <Button variant="outline" onClick={run}>
                    {action}
                  </Button>
                ),
              }}
              waitForFirstPaint
            />
          </>
        )}
      </Nothing>
    </FolioSheet>
  )
}

/** an address that names something the round does not have */
function Missing({ batchId, of }: { batchId: string; of: 'question' | 'group' }) {
  return (
    <FolioSheet label={m.items_tab()}>
      <LoadFailure
        size="section"
        headingLevel={2}
        failure={{
          kind: 'missing',
          title: of === 'question' ? m.items_missingTitle() : m.paper_groupMissing(),
          description: m.items_missingHint(),
          retryable: false,
        }}
        back={{ page: 'assessment/batch-items', params: { batchId }, label: m.items_back() }}
      />
    </FolioSheet>
  )
}

/** changes waiting in questions nobody is looking at: leaving the page still asks about them */
function KeepUnsaved({ holds }: { holds: readonly OpenPlace[] }) {
  useLeaveGuard({ when: true, holds, blocks: (from, to) => from.pathname !== to.pathname })
  return null
}
