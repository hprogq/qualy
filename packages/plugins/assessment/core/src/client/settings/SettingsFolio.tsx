import { useRef, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useNavigate } from 'react-router'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
  useSlotsAhead,
  useUiCollection,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import {
  ContentsHead,
  ContentsLine,
  ContentsList,
  Folio,
  FolioAside,
  FolioBody,
  FolioFoot,
  FolioHead,
  FolioRise,
  FolioSheet,
  FolioSplit,
  FootSpace,
  RiseLine,
  RiseLines,
} from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { OutlineForm } from '@qualy/ui/outline'
import { assessmentApi } from '../api.ts'
import { standingOf } from '../batch/standing.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { useBatchLive } from '../live.ts'
import type { BatchDto } from '../phase/model.ts'
import { type BasicField, partOf } from './basics.ts'
import { BasicsPanel } from './BasicsPanel.tsx'
import {
  type RoundSettingPart,
  roundSettingFigureSlot,
  roundSettings,
  roundSettingSlot,
} from '../../surfaces.ts'
import { ChangesPanel } from './ChangesPanel.tsx'
import { OtherFigure, OtherPart } from './OtherPart.tsx'
import { AddReason } from './ReasonName.tsx'
import { ReasonsPanel } from './ReasonsPanel.tsx'
import {
  OWN_FIRST,
  OWN_LAST,
  type SettingsSection,
  sectionNamed,
  sectionTitle,
} from './sections.ts'
import { StatePanel } from './StatePanel.tsx'
import { termsFigure } from './terms.ts'
import { OfferedTimes, TermsPanel } from './TermsPanel.tsx'
import { type BasicsDraft, useBasics } from './use-basics.ts'
import type { BatchSettingsDto } from './use-reasons.ts'
import * as m from '#messages'

// The settings of a round: its parts on the left with what each holds now,
// and the one that is open on the sheet. On a phone the parts are the page
// and the open one comes up over them.
//
// What a round is called and covers, and how long it gives anybody to answer,
// are saved together, from a bar that is there whichever part is open;
// everything else takes effect as it is done.

const styles = stylex.create({
  // something in this part is not saved yet
  unsaved: {
    display: 'inline-block',
    width: 7,
    height: 7,
    flexShrink: 0,
    borderRadius: 4,
    backgroundColor: tokens.warning,
  },
  table: {
    paddingInline: { default: 28, [breakpoints.phone]: 0 },
    paddingBlockEnd: { default: 32, [breakpoints.phone]: 0 },
  },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'minmax(64px, max-content) minmax(0, 1fr)',
    columnGap: 12,
    rowGap: 11,
    margin: 0,
    fontSize: 14,
    lineHeight: '20px',
  },
  fact: { color: tokens.mutedForeground },
  value: { margin: 0, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' },
  // on a phone the facts end the form they are about
  factsUnder: {
    marginBlockStart: 24,
    paddingBlockStart: 18,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  pending: { display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 10 },
  many: { flexShrink: 0, fontWeight: 600 },
  which: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  why: { color: tokens.danger, textWrap: 'var(--q-tidy-wrap)' },
  keys: { display: 'flex', gap: 8 },
  keyWide: { height: 44, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
})

const STANDING = {
  draft: m.status_draft,
  pending: m.status_pending,
  active: m.status_active,
  archived: m.status_archived,
} as const

const FIELD: Readonly<Record<BasicField, () => string>> = {
  name: m.settings_name,
  range: m.batch_materialRange,
  timezone: m.settings_timezone,
  note: m.settings_note,
  terms: m.settings_terms,
}

const onOffer = (rows: BatchSettingsDto['reasons']['reject']): number =>
  rows.filter((row) => row.enabled && row.kind !== 'system').length

/** what is changed and not saved, and the two ways out of it */
function Unsaved({ basics, wide = false }: { basics: BasicsDraft; wide?: boolean }) {
  const { edits, ready, refused, saving, drop, save } = basics
  const words = (
    <span {...stylex.props(styles.pending)} role={refused === null ? 'status' : 'alert'}>
      <span {...stylex.props(styles.many)}>{m.settings_unsavedCount({ count: edits.length })}</span>
      {refused === null ? (
        <span {...stylex.props(styles.which)}>
          {edits.map((field) => FIELD[field]()).join(m.settings_listJoin())}
        </span>
      ) : (
        <span {...stylex.props(styles.why)}>{refused}</span>
      )}
    </span>
  )
  const size = wide ? stylex.props(styles.keyWide).className : undefined
  const keys = (
    <span {...stylex.props(styles.keys)}>
      <Button variant="outline" disabled={saving} onClick={drop} className={size}>
        {m.settings_discard()}
      </Button>
      <Button disabled={!ready || saving} onClick={save} className={size}>
        {m.plan_saveShort()}
      </Button>
    </span>
  )
  return wide ? (
    <>
      {words}
      {keys}
    </>
  ) : (
    <>
      <FootSpace>{words}</FootSpace>
      {keys}
    </>
  )
}

function Facts({ batch, settings }: { batch: BatchDto; settings: BatchSettingsDto | undefined }) {
  const { moment } = useWhen()
  const at = (when: string) => moment(Date.parse(when))
  const facts: readonly (readonly [string, string | null])[] = [
    [m.settings_created(), settings === undefined ? '' : at(settings.created.at)],
    [
      m.settings_createdBy(),
      settings === undefined ? '' : (settings.created.by ?? m.settings_changeNobody()),
    ],
    [
      m.settings_starts(),
      settings === undefined ? '' : settings.startsAt === null ? null : at(settings.startsAt),
    ],
    [
      m.settings_ended(),
      settings === undefined ? '' : settings.endedAt === null ? null : at(settings.endedAt),
    ],
    [m.settings_people(), m.settings_peopleCount({ count: batch.participantCount })],
    [
      m.settings_stages(),
      settings === undefined
        ? ''
        : settings.stages === 0
          ? m.settings_stagesNone()
          : m.settings_stagesCount({ count: settings.stages }),
    ],
  ]
  return (
    <dl {...stylex.props(styles.facts)}>
      {facts.map(([name, value]) =>
        // a round that has not begun or ended says nothing about it
        value === null ? null : (
          <div key={name} style={{ display: 'contents' }}>
            <dt {...stylex.props(styles.fact)}>{name}</dt>
            <dd {...stylex.props(styles.value)}>
              {value === '' ? <Skeleton height={14} width={92} /> : value}
            </dd>
          </div>
        ),
      )}
    </dl>
  )
}

export function SettingsFolio({ batch }: { batch: BatchDto }) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const navigate = useNavigate()
  const [asked, ask] = usePageQueryState('section', '', { history: 'push' })
  const [, forget] = usePageQueryState('section', '')
  /** whether the open part was opened from here, so that going back leads to its line */
  const opened = useRef(false)
  const section = sectionNamed(asked)
  const params = { batchId: batch.id }
  const editable = batch.manageable && batch.status !== 'archived'
  const basics = useBasics(batch, editable)
  const settings = useQuery({
    ...query.assessment.getBatchSettings.queryOptions({ params }),
    staleTime: 30_000,
  })
  useBatchLive(batch.id, ({ kinds, stale }) => {
    const told = (...these: Parameters<typeof kinds.has>[0][]) =>
      these.some((kind) => kinds.has(kind))
    if (
      told('sync', 'settings-changed', 'phase-changed', 'plan-changed', 'review-instance-changed')
    ) {
      stale(query.assessment.getBatchSettings.key({ params }))
    }
    if (told('sync', 'settings-changed', 'phase-changed', 'plan-changed')) {
      stale(query.assessment.listBatchChanges.key())
    }
  })

  const held = settings.data
  const figure: Readonly<Record<SettingsSection, string | undefined>> = {
    basics: undefined,
    terms: termsFigure(basics.shown.terms),
    reject: held && m.settings_reasonCount({ count: onOffer(held.reasons.reject) }),
    escalate: held && m.settings_reasonCount({ count: onOffer(held.reasons.escalate) }),
    state: STANDING[standingOf(batch.status, batch.currentPhaseId)](),
    changes: undefined,
  }
  /** the parts with something changed and not saved yet */
  const touched = new Set(basics.edits.map(partOf))
  const mark = (one: SettingsSection): ReactNode =>
    (one === 'basics' || one === 'terms') && touched.has(one) ? (
      <span role="img" aria-label={m.settings_unsavedMark()} {...stylex.props(styles.unsaved)} />
    ) : undefined

  /** what is read beside the round itself, on its way or not to be had */
  const reading = (children: (held: BatchSettingsDto) => ReactNode) => (
    <AsyncSection
      pending={settings.isPending}
      error={settings.isError && held === undefined ? failures.of(settings.error) : null}
      retrying={settings.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void settings.refetch()}
      skeleton={<OutlineForm />}
    >
      {held !== undefined && children(held)}
    </AsyncSection>
  )
  const form = <BasicsPanel shown={basics.shown} editable={editable} onChange={basics.put} />
  const terms = (
    <TermsPanel
      batch={batch}
      saved={basics.saved.terms}
      shown={basics.shown.terms}
      editable={editable}
      onChange={(next) => basics.put({ terms: next })}
    />
  )
  const offered = basics.shown.terms !== null && <OfferedTimes terms={basics.shown.terms} />
  const reasons = (act: 'reject' | 'escalate') =>
    reading(({ reasons: lists }) => (
      <ReasonsPanel batchId={batch.id} act={act} rows={lists[act]} editable={editable} />
    ))
  const state = reading((read) => (
    <StatePanel batch={batch} settings={read} bypass={basics.bypass} />
  ))
  const adding = (act: SettingsSection, wide: boolean) =>
    (act === 'reject' || act === 'escalate') && editable && held !== undefined ? (
      <AddReason batchId={batch.id} act={act} rows={held.reasons[act]} wide={wide} />
    ) : undefined
  const noted = (one: SettingsSection) =>
    (one === 'reject' || one === 'escalate') && held !== undefined
      ? m.settings_reasonsOn({ count: onOffer(held.reasons[one]) })
      : undefined

  // what other plugins keep of a round stands among its own parts
  const others = useUiCollection(roundSettings).toSorted((a, b) => a.order - b.order)
  useSlotsAhead(roundSettingSlot, roundSettingFigureSlot)
  const other = others.find(({ id }) => id === asked)
  const lines: readonly {
    readonly id: string
    readonly name: string
    readonly figure: ReactNode
    readonly mark?: ReactNode
  }[] = [
    ...OWN_FIRST.map((one) => ({ id: one, one })),
    ...others.map(({ id, label }) => ({ id, label })),
    ...OWN_LAST.map((one) => ({ id: one, one })),
  ].map((line) =>
    'one' in line
      ? {
          id: line.id,
          name: sectionTitle(line.one),
          figure: figure[line.one],
          mark: mark(line.one),
        }
      : {
          id: line.id,
          name: line.label,
          figure: <OtherFigure id={line.id} batchId={batch.id} />,
        },
  )
  const theirs = (id: string, draw: (part: RoundSettingPart) => ReactNode) => (
    <OtherPart
      key={id}
      id={id}
      batch={{ id: batch.id, name: batch.name, people: batch.participantCount }}
      editable={editable}
      draw={draw}
    />
  )
  const unsaved = basics.edits.length > 0 && (
    <FolioFoot acting label={m.settings_unsavedMark()}>
      <Unsaved basics={basics} />
    </FolioFoot>
  )

  // at a desk something is always open
  const here = section ?? 'basics'
  // and a sheet on its way down keeps what it was showing
  const risen = useLingering(section)
  const risenOther = useLingering(other ?? null)
  const shut = () => {
    if (opened.current) {
      opened.current = false
      void navigate(-1)
    } else forget('')
  }

  return (
    <>
      <AtWidth from={768}>
        <Folio
          opened={other?.id ?? here}
          label={m.settings_tab()}
          contents={
            <>
              <ContentsHead title={m.settings_tab()} />
              <ContentsList label={m.settings_tab()}>
                {lines.map(({ id, ...line }) => (
                  <ContentsLine
                    key={id}
                    id={id}
                    {...line}
                    chosen={id === (other?.id ?? here)}
                    tall
                    onPick={() => ask(id)}
                  />
                ))}
              </ContentsList>
            </>
          }
        >
          {other !== undefined ? (
            theirs(other.id, ({ note, tools, list = false, children }) => (
              <FolioSheet label={other.label}>
                <FolioHead
                  page={m.settings_tab()}
                  title={other.label}
                  note={note}
                  tools={tools}
                  contentsLabel={m.settings_choose()}
                  ruled
                />
                {list ? (
                  <FolioBody xstyle={styles.table}>{children}</FolioBody>
                ) : (
                  <FolioBody inset>{children}</FolioBody>
                )}
                {unsaved}
              </FolioSheet>
            ))
          ) : (
            <FolioSheet label={sectionTitle(here)}>
              <FolioHead
                page={m.settings_tab()}
                title={sectionTitle(here)}
                note={noted(here)}
                tools={adding(here, false)}
                contentsLabel={m.settings_choose()}
                ruled
              />
              {here === 'basics' ? (
                <FolioSplit>
                  <FolioBody inset>{form}</FolioBody>
                  <FolioAside label={m.settings_facts()}>
                    <Facts batch={batch} settings={held} />
                  </FolioAside>
                </FolioSplit>
              ) : here === 'terms' ? (
                <FolioSplit>
                  <FolioBody inset>{terms}</FolioBody>
                  {offered !== false && (
                    <FolioAside label={m.settings_termsOffered()}>{offered}</FolioAside>
                  )}
                </FolioSplit>
              ) : here === 'state' ? (
                <FolioBody inset>{state}</FolioBody>
              ) : (
                <FolioBody xstyle={styles.table}>
                  {here === 'changes' ? <ChangesPanel batchId={batch.id} /> : reasons(here)}
                </FolioBody>
              )}
              {unsaved}
            </FolioSheet>
          )}
        </Folio>
      </AtWidth>

      <AtWidth below={768}>
        <FolioSheet>
          <FolioHead page={m.settings_tab()} title={m.settings_tab()} />
          <RiseLines label={m.settings_tab()}>
            {lines.map(({ id, ...line }) => (
              <RiseLine
                key={id}
                id={id}
                {...line}
                onPick={() => {
                  opened.current = true
                  ask(id)
                }}
              />
            ))}
          </RiseLines>
          {unsaved}
        </FolioSheet>
        {risenOther !== null &&
          theirs(risenOther.id, ({ note, tools, children }) => (
            <FolioRise
              open={other !== undefined}
              title={risenOther.label}
              note={note}
              onClose={shut}
              foot={tools}
            >
              {children}
            </FolioRise>
          ))}
        <FolioRise
          open={section !== null}
          title={risen === null ? '' : sectionTitle(risen)}
          note={risen === null ? undefined : noted(risen)}
          onClose={shut}
          footActing={risen === 'basics' || risen === 'terms'}
          foot={
            risen === 'basics' || risen === 'terms'
              ? basics.edits.length > 0 && <Unsaved basics={basics} wide />
              : risen !== null && adding(risen, true)
          }
        >
          {risen === 'basics' ? (
            <>
              {form}
              <div {...stylex.props(styles.factsUnder)}>
                <Facts batch={batch} settings={held} />
              </div>
            </>
          ) : risen === 'terms' ? (
            <>
              {terms}
              {offered !== false && <div {...stylex.props(styles.factsUnder)}>{offered}</div>}
            </>
          ) : risen === 'state' ? (
            state
          ) : risen === 'changes' ? (
            <ChangesPanel batchId={batch.id} />
          ) : (
            risen !== null && reasons(risen)
          )}
        </FolioRise>
      </AtWidth>
    </>
  )
}
