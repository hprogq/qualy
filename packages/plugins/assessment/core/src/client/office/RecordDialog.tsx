import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { useLoadFailure } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { FolioTabs } from '@qualy/ui/folio'
import { Tabs } from '@qualy/ui/tabs'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { OutlineRows } from '@qualy/ui/outline'
import { PeoplePicker } from '../choosing/PeoplePicker.tsx'
import { pathOf } from '../claims/model.ts'
import { administrativeItemsOf, type ItemDto } from '../entry/model.ts'
import type { Chosen } from './deeds.ts'
import { QuestionChoice, QuestionList } from './QuestionChoice.tsx'
import { RecordFields } from './RecordFields.tsx'
import { targetNote, whyRefused } from './refusal-words.ts'
import type { Office } from './use-office.ts'
import { useRecording } from './use-recording.ts'
import { isBare, type Targets, useTargets } from './use-targets.ts'
import { WorkBody, WorkWindow } from '../choosing/WorkWindow.tsx'
import * as m from '#messages'

// Recording one determination for one person or for many, in one window:
// whom on the left, what and why on the right, and what it comes to at the
// foot.

const styles = stylex.create({
  more: {
    display: { default: 'inline', [breakpoints.phone]: 'none' },
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  fill: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  what: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlock: { default: '16px 26px', [breakpoints.phone]: '16px 24px' },
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
  },
  first: {
    margin: 0,
    paddingBlock: 56,
    paddingInline: 24,
    textAlign: 'center',
    color: tokens.surfaceMutedForeground,
  },
  tabs: {
    display: 'flex',
    flexShrink: 0,
    minHeight: 46,
    alignItems: 'center',
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
})

/** which half stands in the hand */
type Half = 'who' | 'what'

function Whom({ targets, item }: { targets: Targets; item: ItemDto }) {
  const failures = useLoadFailure()
  const number = useTerm(authTerms.businessNumber)
  const { targets: read, choosing } = targets
  const answer = read.data
  const question = { maxEntries: answer?.maxEntries ?? null, item }
  return (
    <AsyncSection
      pending={read.isPending && !read.isError}
      error={read.isError && answer === undefined ? failures.of(read.error) : null}
      retrying={read.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void read.refetch()}
      xstyle={styles.fill}
      skeleton={<OutlineRows single lead="box" />}
    >
      {answer === undefined ? null : answer.units.length === 0 || answer.shut !== null ? (
        <p data-testid="nobody-to-record" {...stylex.props(styles.first)}>
          {answer.shut === null ? m.office_nobodyThere() : whyRefused(answer.shut)}
        </p>
      ) : (
        <PeoplePicker
          choosing={choosing}
          idOf={(person) => person.participantId}
          lineOf={(person) => ({
            name: person.name,
            number: person.businessNo,
            note: targetNote(person, question),
          })}
          may={(person) => person.refused === null}
          bare={isBare}
          inUnit={targets.inUnit}
          found={targets.found}
          byNumber={targets.byNumber}
          words={{
            title: m.office_whom(),
            seek: m.office_seekWhom({ number }),
            everybody: m.office_everybody(),
            can: (count) => m.office_canRecord({ count }),
            canGroup: m.office_canGroup(),
            cannotGroup: m.office_cannotGroup(),
            missing: m.office_notYours(),
          }}
        />
      )}
    </AsyncSection>
  )
}

/** the window once it is known which question it is about */
function OnQuestion({
  work,
  item,
  people,
  onClose,
  onDone,
}: {
  work: Office
  item: ItemDto
  people: readonly Chosen[]
  onClose: () => void
  onDone: (itemId: string) => void
}) {
  const phone = useIsMobile()
  const targets = useTargets({ batchId: work.batch.id, itemId: item.id, people })
  const recording = useRecording({
    batchId: work.batch.id,
    item,
    targets,
    onDone: () => onDone(item.id),
  })
  const { many } = targets.choosing
  const [half, setHalf] = useState<Half>(people.length > 0 ? 'what' : 'who')
  const { wants, worth } = recording
  const ready = wants === null
  const whom = phone && half === 'who'
  return (
    <WorkBody
      tabs={
        phone && (
          <Tabs value={half} onValueChange={(next) => setHalf(next as Half)}>
            <div {...stylex.props(styles.tabs)}>
              <FolioTabs
                label={m.office_recordTitle()}
                chosen={half}
                tabs={[
                  { value: 'who', name: m.office_whom(), ...(many === 0 ? {} : { count: many }) },
                  { value: 'what', name: m.office_content() },
                ]}
              />
            </div>
          </Tabs>
        )
      }
      first={
        phone && !whom
          ? null
          : { name: m.office_whom(), width: 412, body: <Whom targets={targets} item={item} /> }
      }
      second={
        whom
          ? null
          : {
              name: m.office_content(),
              body: (
                <div {...stylex.props(styles.what)}>
                  <RecordFields batch={work.batch} item={item} recording={recording} many={many} />
                </div>
              ),
            }
      }
      foot={
        whom
          ? {
              says: null,
              ready: false,
              key: m.office_next(),
              disabled: many === 0,
              onAct: () => setHalf('what'),
            }
          : {
              says: !ready
                ? wants
                : worth === null
                  ? m.office_comesToPeople({ count: many })
                  : m.office_comesTo({ count: many, worth }),
              ready,
              key: many === 0 ? m.office_record() : m.office_recordKey({ count: many }),
              disabled: !ready || recording.busy,
              onAct: recording.record,
            }
      }
      onClose={onClose}
    />
  )
}

export function RecordDialog({
  open,
  work,
  itemId,
  people,
  onClose,
  onDone,
}: {
  open: boolean
  work: Office
  /** the question it is about; null for one to be chosen in it */
  itemId: string | null
  /** the ones chosen as it opens */
  people: readonly Chosen[]
  onClose: () => void
  /** something was recorded on this question */
  onDone: (itemId: string) => void
}) {
  const all = administrativeItemsOf(work.items)
  // where there is only one there is nothing to choose
  const [chosen, setChosen] = useState(itemId ?? (all.length === 1 ? all[0]!.id : null))
  const item = all.find((one) => one.id === chosen)
  const phone = useIsMobile()
  const [asking, setAsking] = useState(false)
  return (
    <WorkWindow
      open={open}
      testId="record-dialog"
      width="960px"
      title={m.office_recordTitle()}
      about={
        item !== undefined &&
        !asking && (
          <>
            <QuestionChoice
              work={work}
              itemId={item.id}
              onChoose={setChosen}
              onAsk={phone ? () => setAsking(true) : undefined}
            />
            <span {...stylex.props(styles.more)}>
              {[
                pathOf(item, work.groups).join(' / '),
                item.maxEntries === null
                  ? ''
                  : item.maxEntries === 1
                    ? m.office_onceEach()
                    : m.office_mostEach({ count: item.maxEntries }),
              ]
                .filter((one) => one !== '')
                .join(m.records_comma())}
            </span>
          </>
        )
      }
      onClose={onClose}
    >
      {item === undefined || asking ? (
        <WorkBody
          first={null}
          second={{
            name: m.office_chooseQuestion(),
            body: (
              <QuestionList
                wide
                work={work}
                itemId={item?.id ?? null}
                onChoose={(next) => {
                  setAsking(false)
                  setChosen(next)
                }}
              />
            ),
          }}
          foot={{
            says: m.office_wantsQuestion(),
            ready: false,
            key: m.office_record(),
            disabled: true,
            onAct: () => {},
          }}
          onClose={onClose}
        />
      ) : (
        <OnQuestion
          // who can be recorded on and what is asked are another question's: nothing is carried over
          key={item.id}
          work={work}
          item={item}
          people={item.id === itemId ? people : []}
          onClose={onClose}
          onDone={onDone}
        />
      )}
    </WorkWindow>
  )
}
