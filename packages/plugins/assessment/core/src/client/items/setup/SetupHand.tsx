import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Folio, FolioFoot, FolioLevel, FolioSheet } from '@qualy/ui/folio'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { PageLink } from '@qualy/web-runtime'
import { BackToContents } from '../../contents/BackToContents.tsx'
import { useStepInto } from '../../contents/use-step-into.ts'
import type { SetupPanel } from '../place.ts'
import { addressOf } from '../question-keys.ts'
import { PreviewRise } from '../preview/Preview.tsx'
import { StoppedLine } from '../question/QuestionSheet.tsx'
import { BasicsPage } from './basics/BasicsPage.tsx'
import { BasisPage } from './basis/BasisPage.tsx'
import { FieldsHand } from './hand/FieldsHand.tsx'
import { FlowHand } from './hand/FlowHand.tsx'
import { ScoringHand } from './hand/ScoringHand.tsx'
import { VersionsHand } from './hand/VersionsHand.tsx'
import { FlowTools } from './flow/FlowTools.tsx'
import { LEAVES, leafName, leafOf, partOf } from './parts.ts'
import { Refusal } from './Refusal.tsx'
import { useSays } from './Says.tsx'
import type { Setup } from './setup.ts'
import { SaveKeys, SetupMenu } from './SetupHead.tsx'
import { useBeside } from './use-beside.ts'
import * as m from '#messages'

// The same question in the hand: a page that says what each of its pages is
// set to, and each of them a level deeper. The keys stand at the foot under
// the thumb, and what is chosen or written comes up from below.

const styles = stylex.create({
  standing: { display: 'inline-flex', minWidth: 0, alignItems: 'center', gap: 7 },
  dot: { width: 7, height: 7, flexShrink: 0, borderRadius: '50%', backgroundColor: marks.due },
  used: { backgroundColor: marks.settled },
  stopped: { backgroundColor: marks.past },
  proposed: { backgroundColor: tokens.generatedFrom },
  proposedState: { color: tokens.generatedFrom },
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  unsaved: { flexShrink: 0, color: tokens.warningForeground },
  // it takes the room there is, so that the foot is at the foot from the first
  held: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexDirection: 'column',
    margin: 0,
    padding: 0,
    borderWidth: 0,
  },
  // ---- what each page is set to ----
  home: { paddingBlockEnd: 30, paddingInline: layout.pageGutter },
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 68,
    alignItems: 'center',
    gap: 14,
    paddingBlock: 10,
    paddingInline: 0,
    borderWidth: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontFamily: 'inherit',
    fontSize: 16,
    lineHeight: '24px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  apart: {
    marginBlockStart: 22,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  icon: { width: 19, height: 19, flexShrink: 0, color: tokens.surfaceMutedForeground },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'block', fontWeight: 600 },
  says: {
    display: 'block',
    overflow: 'hidden',
    fontSize: 14,
    lineHeight: '20px',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  due: { color: tokens.warningForeground },
  goes: { width: 18, height: 18, flexShrink: 0, color: tokens.mutedForeground },
  // ---- why it cannot be saved ----
  stop: {
    paddingBlock: '10px 4px',
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 15,
    lineHeight: '22px',
    backgroundColor: `color-mix(in oklab, ${marks.due} 9%, ${tokens.background})`,
  },
  stopWord: { margin: 0, paddingBlockEnd: 6, fontWeight: 600, color: tokens.warningForeground },
  way: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 46,
    alignItems: 'center',
    gap: 10,
    padding: 0,
    borderWidth: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: `color-mix(in oklab, ${marks.due} 22%, transparent)`,
    font: 'inherit',
    fontWeight: 600,
    textAlign: 'start',
    color: tokens.foreground,
    backgroundColor: 'transparent',
  },
  wayName: { flexShrink: 0 },
  wayWords: { minWidth: 0, flexGrow: 1, fontWeight: 400, color: tokens.warningForeground },
  act: { flexGrow: 1, flexBasis: 0, height: 46, fontSize: 16 },
})

/** how the question stands, in the line under its name */
function Standing({ setup: { question } }: { setup: Setup }) {
  const { status, item, dirty, written, proposed } = question
  const revision = item?.currentRevision?.revisionNo
  const makes = item === null ? proposed?.makes : undefined
  return (
    <span
      data-testid="setup-standing"
      {...stylex.props(styles.standing, makes !== undefined && styles.proposedState)}
    >
      <span
        aria-hidden
        {...stylex.props(
          styles.dot,
          status === 'active' && styles.used,
          status === 'voided' && styles.stopped,
          makes !== undefined && styles.proposed,
        )}
      />
      {makes?.standing ??
        (status === 'active'
          ? m.items_structureStatusLive
          : status === 'voided'
            ? m.items_statusVoided
            : m.items_statusDraft)()}
      {revision !== undefined && <span>{m.items_versionNo({ no: revision })}</span>}
      {(makes === undefined ? dirty : written) && (
        <span {...stylex.props(styles.unsaved)}>{m.items_listUnsaved()}</span>
      )}
    </span>
  )
}

function Home({ setup, onOpen }: { setup: Setup; onOpen: (panel: SetupPanel) => void }) {
  const says = useSays(setup)
  const { owed } = setup
  return (
    <nav aria-label={m.setup_pages()} data-testid="setup-home" {...stylex.props(styles.home)}>
      {LEAVES.map(({ leaf, icon: Icon, name }) => {
        const owes = leaf === 'versions' ? undefined : owed[leaf]
        return (
          <button
            key={leaf}
            type="button"
            data-leaf={leaf}
            onClick={() => onOpen(leaf)}
            {...stylex.props(styles.row, leaf === 'versions' && styles.apart)}
          >
            <Icon aria-hidden {...stylex.props(styles.icon)} />
            <span {...stylex.props(styles.words)}>
              <span {...stylex.props(styles.name)}>{name({})}</span>
              <span {...stylex.props(styles.says, owes !== undefined && styles.due)}>
                {owes ?? says[leaf]}
              </span>
            </span>
            <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
          </button>
        )
      })}
    </nav>
  )
}

/** why it cannot be saved yet, and the way to each page that wants something */
function Stopped({ setup: { saving, owed, to } }: { setup: Setup }) {
  if (saving.stopped === null) return null
  return (
    <div role="alert" data-testid="setup-stopped" {...stylex.props(styles.stop)}>
      <p {...stylex.props(styles.stopWord)}>
        {saving.stopped === 'publish' ? m.setup_noPublish() : m.setup_noSave()}
      </p>
      {LEAVES.map(({ leaf }) => {
        const words = leaf === 'versions' ? undefined : owed[leaf]
        return (
          words !== undefined && (
            <button
              key={leaf}
              type="button"
              data-testid={`setup-owes-${leaf}`}
              onClick={() => {
                saving.onUnstop()
                to(leaf)
              }}
              {...stylex.props(styles.way)}
            >
              <span {...stylex.props(styles.wayName)}>{leafName(leaf)}</span>
              <span {...stylex.props(styles.wayWords)}>{words}</span>
              <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
            </button>
          )
        )
      })}
    </div>
  )
}

export function SetupHand({ setup, panel }: { setup: Setup; panel: SetupPanel }) {
  const { work, question, placement, readOnly, to } = setup
  const { draft, item } = question
  const home = panel === 'home'
  const leaf = leafOf(panel)
  const step = useStepInto(!home)
  const desk = useBeside(setup.preview, home ? 'basics' : leaf, false)
  const looking = desk.open === true
  const lasting = useLingering(looking ? true : null)
  /** something several of are chosen, and the foot is about them */
  const [acting, setActing] = useState(false)
  const title = draft.title.trim() === '' ? m.items_untitled() : draft.title.trim()
  const open = (next: SetupPanel) => {
    step.into()
    to(next)
  }
  const page = () => {
    switch (panel) {
      case 'home':
        return <Home setup={setup} onOpen={open} />
      case 'basics':
        return <BasicsPage setup={setup} />
      case 'scoring':
        return <ScoringHand setup={setup} />
      case 'fields':
        return <FieldsHand setup={setup} onActing={setActing} />
      case 'review':
        return <FlowHand setup={setup} />
      case 'basis':
        return <BasisPage hand setup={setup} />
      case 'versions':
        return null
    }
  }
  const search = { question: item?.id ?? addressOf(setup.composing) }
  // one that is only proposed is read as it was proposed, until something is written into it
  const reads = item?.id ?? (question.written ? undefined : question.proposed?.makes?.id)
  // its versions are a list with a level of its own under it
  if (panel === 'versions')
    return (
      <Folio opened={panel} label={m.setup_rail()}>
        <VersionsHand setup={setup} onBack={step.back} />
      </Folio>
    )
  return (
    <Folio opened={panel} label={m.setup_rail()}>
      <FolioSheet
        label={home ? title : leafName(leaf)}
        level={
          <FolioLevel
            back={(key) =>
              home ? (
                // to the question itself, or to the list where it was never saved
                <PageLink
                  page="assessment/batch-items"
                  params={{ batchId: work.batchId }}
                  {...(reads === undefined ? {} : { search: { question: reads } })}
                  aria-label={reads === undefined ? m.items_back() : m.setup_backToQuestion()}
                  data-testid="setup-back"
                  {...key}
                />
              ) : (
                <BackToContents
                  page="assessment/batch-items"
                  batchId={work.batchId}
                  search={{ ...search, panel: 'home' }}
                  label={m.setup_backToPages()}
                  onPress={step.back}
                  {...key}
                />
              )
            }
            name={home ? title : leafName(leaf)}
            crumb={
              home ? (
                <Standing setup={setup} />
              ) : (
                <span {...stylex.props(styles.standing)}>
                  <span {...stylex.props(styles.cut)}>{title}</span>
                  {(question.proposed?.makes === undefined ? question.dirty : question.written) && (
                    <span {...stylex.props(styles.unsaved)}>{m.items_listUnsaved()}</span>
                  )}
                </span>
              )
            }
            keys={
              home ? (
                !work.closed && <SetupMenu setup={setup} />
              ) : leaf === 'review' && draft.mode === 'review' && !readOnly ? (
                <FlowTools short setup={setup} />
              ) : undefined
            }
          />
        }
      >
        <Refusal setup={setup} />
        <Stopped setup={setup} />
        {home && item !== null && <StoppedLine work={work} item={item} />}
        <fieldset
          disabled={readOnly && !(home || panel === 'basis')}
          data-testid="setup-page"
          data-leaf={panel}
          {...stylex.props(styles.held)}
        >
          {page()}
        </fieldset>
        {!acting && (
          <FolioFoot>
            <Button
              variant="outline"
              data-testid="preview-open"
              onClick={() => desk.setOpen(true)}
              className={stylex.props(styles.act).className}
            >
              {m.preview_open()}
            </Button>
            <SaveKeys wide setup={setup} />
          </FolioFoot>
        )}
      </FolioSheet>
      {lasting !== null && (
        <PreviewRise
          given={{
            question,
            under: setup.composing,
            materialRange: work.batch.materialRange,
            placement,
            onGo: (problem) => {
              desk.setOpen(false)
              to(partOf(problem))
            },
          }}
          desk={desk}
          open={looking}
        />
      )}
    </Folio>
  )
}
