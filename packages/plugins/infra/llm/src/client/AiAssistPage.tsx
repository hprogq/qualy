'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  ContentsGap,
  ContentsHeading,
  ContentsLine,
  FolioBody,
  FolioHead,
  FolioKey,
  FolioPage,
  FolioSheet,
} from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Dot, Status, Tag } from '@qualy/ui/screen'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@qualy/ui/dialog'
import { useLingering } from '@qualy/ui/use-lingering'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  LoadFailure,
  ScreenFill,
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
  usePageTitle,
  useReadAhead,
  useWayBack,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useReaderZone, useWhen } from '@qualy/web-runtime/when'
import type { CapabilityState, ChangeRow, SettingsChange, SettingsView } from '../api.ts'
import { AbilitySheet } from './ability/AbilitySheet.tsx'
import { Changes } from './acts/Changes.tsx'
import { EnableWindow } from './acts/EnableWindow.tsx'
import { InstitutionDialog } from './acts/InstitutionDialog.tsx'
import { ReviewWindow } from './acts/ReviewWindow.tsx'
import { AgreementSheet } from './agreement/AgreementSheet.tsx'
import { llmApi } from './api.ts'
import { ChangesSheet } from './changes/ChangesSheet.tsx'
import { OverviewSheet } from './overview/OverviewSheet.tsx'
import { OverviewWaiting } from './overview/OverviewWaiting.tsx'
import { zoned } from './reads.ts'
import { useSettingsChange } from './settings-change.ts'
import { PeopleSheet } from './people/PeopleSheet.tsx'
import { AGREEMENT, CHANGES, PEOPLE, type Stage, stageOf, waitsFor } from './stage.ts'
import { ReadDialog, TermsDialog } from './Terms.tsx'
import { abilityUpdate, serviceUpdate } from './update-words.ts'
import * as m from '#messages'

// What an administrator decides about AI for the whole institution
// (§32.111): whether it is on, which abilities are open, who processes the
// data, under what agreement, and every change that was made. Each has a page
// of its own, and each ability has one.

const STANDS: Record<Stage, { readonly tone: 'ok' | 'warn' | 'off'; readonly say: () => string }> =
  {
    before: { tone: 'off', say: m.state_before },
    off: { tone: 'off', say: m.ai_state_off },
    paused: { tone: 'warn', say: m.ai_state_paused },
    on: { tone: 'ok', say: m.ai_state_on },
  }

const styles = stylex.create({
  says: { margin: 0, textWrap: 'var(--q-tidy-wrap)' },
})

/** a change waiting for the reader's word, with what the server had to say about it */
interface Asked {
  readonly change: SettingsChange
  readonly body: string
  readonly digest: string
}

const agreementIn = (body: string) => body.startsWith('# ')

function Settings({ settings }: { settings: SettingsView }) {
  const query = useApiQuery(llmApi)
  const zone = useReaderZone()
  const when = useWhen()
  const [view, setView] = usePageQueryState('view', '', { history: 'push' })
  const [asked, ask] = useState<Asked | null>(null)
  const [enabling, enable] = useState(false)
  const [stopping, stop] = useState<SettingsChange | null>(null)
  const [editing, edit] = useState(false)
  const [reading, read] = useState<{ readonly title: string; readonly id: string } | null>(null)
  const { service, capabilities, providers, details } = settings
  const stage = stageOf(settings)
  const lately = useQuery({
    ...query.llmFeatures.use.queryOptions(zoned(zone)),
    enabled: stage !== 'before',
    staleTime: 60_000,
    retry: false,
  })
  const reach = useQuery({
    ...query.llmFeatures.reach.queryOptions(),
    staleTime: 60_000,
    retry: false,
  })
  const use = lately.isError ? null : lately.data
  const ahead = useReadAhead()
  const { preview, make } = useSettingsChange({
    onDone: () => {
      ask(null)
      stop(null)
    },
    // the text that moved is put up again as it now stands, with nothing ticked
    onStale: () => asked !== null && begin(asked.change),
    onUnavailable: () => ask(null),
  })
  // the server is asked first: it says whether the terms have to be read again
  const begin = (change: SettingsChange) =>
    preview.mutate(change, {
      onSuccess: (answer) => ask({ change, body: answer.body, digest: answer.digest }),
    })
  const confirm = () => asked !== null && make.mutate({ ...asked.change, digest: asked.digest })
  const busy = preview.isPending || make.isPending
  const named = (change: SettingsChange | null) =>
    capabilities.find(({ code }) => code === change?.capabilities?.[0])
  const ability = capabilities.find(({ code }) => code === view)
  const page =
    view === AGREEMENT || view === CHANGES || (view === PEOPLE && stage !== 'before')
      ? view
      : (ability?.code ?? '')
  const show = (next: string) => setView(next)

  const timesOf = ({ code }: CapabilityState) =>
    use?.capabilities.find((one) => one.code === code)?.days.reduce((all, one) => all + one, 0)
  const line = (one: CapabilityState) => {
    const times = timesOf(one)
    return (
      <ContentsLine
        key={one.code}
        id={one.code}
        name={one.name}
        chosen={ability?.code === one.code}
        {...(times !== undefined && (one.enabled || times > 0)
          ? { figure: m.figure({ count: times }) }
          : {})}
        {...(stage === 'on' && one.enabled && one.state === 'paused'
          ? { mark: <Dot tone="warn" label={m.ai_state_paused()} /> }
          : stage === 'on' && waitsFor(one) !== null
            ? { mark: <Dot tone="warn" label={m.ai_attention()} /> }
            : {})}
        onPick={() => show(one.code)}
      />
    )
  }
  const open = capabilities.filter(({ enabled }) => enabled)
  const shut = capabilities.filter(({ enabled }) => !enabled)

  // ---- what is asked for ----
  const shown = useLingering(asked)
  const agreement = shown !== null && agreementIn(shown.body)
  const about = named(shown?.change ?? null)
  const again = shown !== null && shown.body === ''
  const source = shown?.change.kind === 'enable' ? service : about
  const stopped = useLingering(stopping)
  const stoppedOne = named(stopped)
  const lastly =
    stoppedOne === undefined
      ? undefined
      : use?.capabilities.find(({ code }) => code === stoppedOne.code)?.people

  const { tone, say } = STANDS[stage]
  const abilityStand = (one: CapabilityState) =>
    !one.enabled ? (
      <Status tone="off">{m.group_shut()}</Status>
    ) : stage === 'off' ? (
      <Status tone="off">{m.ai_state_off()}</Status>
    ) : one.state === 'paused' ? (
      <Status tone="warn">{m.ai_state_paused()}</Status>
    ) : (
      <Status tone="ok">{m.group_open()}</Status>
    )
  const serviceKey =
    stage === 'before' ? (
      <Button disabled={!service.available} onClick={() => enable(true)}>
        {m.enable_title()}
      </Button>
    ) : stage === 'off' ? (
      <Button disabled={busy || !service.available} onClick={() => begin({ kind: 'enable' })}>
        {m.ai_enable()}
      </Button>
    ) : (
      <Button variant="outline" disabled={busy} onClick={() => stop({ kind: 'disable' })}>
        {m.ai_disable()}
      </Button>
    )
  const turn = (one: CapabilityState, on: boolean) => {
    const change = { capabilities: [one.code] } as const
    if (on) begin({ kind: 'open', ...change })
    else stop({ kind: 'close', ...change })
  }
  const abilityKey = (one: CapabilityState) =>
    stage !== 'on' ? undefined : one.enabled ? (
      <Button variant="outline" disabled={busy} onClick={() => turn(one, false)}>
        {m.ability_closeKey()}
      </Button>
    ) : (
      <Button disabled={busy || !one.available} onClick={() => turn(one, true)}>
        {m.ability_open()}
      </Button>
    )
  const back = useWayBack({
    page: 'llm/tenant',
    by: ['view'],
    label: commonMessages.action_backTo({ name: m.ai_title() }),
  })
  const tools = ability !== undefined ? abilityKey(ability) : page === '' ? serviceKey : undefined
  const reviewAll = () => begin({ kind: 'reconfirm' })
  const review = (one: CapabilityState) => begin({ kind: 'reconfirm', capabilities: [one.code] })
  const terms = (row: ChangeRow) =>
    read({ id: row.id, title: row.capabilities[0]?.name ?? m.view_agreement() })
  return (
    <>
      <FolioPage
        title={m.ai_title()}
        opened={page}
        back={back}
        onAhead={(id) => {
          if (id === AGREEMENT) ahead(query.llmFeatures.agreement.queryOptions())
        }}
        {...(stage === 'before' || use === null ? {} : { note: m.page_lately() })}
        lines={
          <>
            <ContentsLine
              id="overview"
              tall
              name={m.view_overview()}
              chosen={page === ''}
              onPick={() => show('')}
            />
            {stage !== 'before' && (
              <ContentsLine
                id={PEOPLE}
                name={m.view_people()}
                chosen={page === PEOPLE}
                onPick={() => show(PEOPLE)}
              />
            )}
            <ContentsLine
              id={AGREEMENT}
              name={m.view_agreement()}
              chosen={page === AGREEMENT}
              onPick={() => show(AGREEMENT)}
            />
            <ContentsLine
              id={CHANGES}
              name={m.view_changes()}
              chosen={page === CHANGES}
              onPick={() => show(CHANGES)}
            />
            {capabilities.length > 0 && <ContentsGap />}
            {stage === 'before' ? (
              <>
                {capabilities.length > 0 && <ContentsHeading>{m.group_offered()}</ContentsHeading>}
                {capabilities.map(line)}
              </>
            ) : (
              <>
                {open.length > 0 && <ContentsHeading>{m.group_open()}</ContentsHeading>}
                {open.map(line)}
                {shut.length > 0 && <ContentsHeading>{m.group_shut()}</ContentsHeading>}
                {shut.map(line)}
              </>
            )}
          </>
        }
      >
        <FolioSheet>
          <FolioHead
            ruled
            page={m.ai_title()}
            title={
              ability?.name ??
              (page === AGREEMENT
                ? m.view_agreement()
                : page === CHANGES
                  ? m.view_changes()
                  : page === PEOPLE
                    ? m.view_people()
                    : m.view_overview())
            }
            contentsLabel={m.page_choose()}
            {...(ability !== undefined
              ? { standing: abilityStand(ability) }
              : page === ''
                ? {
                    standing: (
                      <Status tone={tone} data-testid="ai-state">
                        {say()}
                      </Status>
                    ),
                  }
                : page === AGREEMENT
                  ? { note: <Tag>{m.agreement_version({ version: settings.version })}</Tag> }
                  : {})}
            {...(page === ''
              ? {
                  handKeys: <FolioKey label={m.view_changes()} onClick={() => show(CHANGES)} />,
                }
              : {})}
            {...(tools === undefined ? {} : { tools })}
          />
          {ability !== undefined ? (
            <AbilitySheet
              key={ability.code}
              ability={ability}
              stage={stage}
              providers={providers.filter((one) => one.capabilities.includes(ability.code))}
              use={stage === 'before' ? null : use}
              reach={reach.isError ? null : reach.data}
              onReview={() => review(ability)}
              onTerms={() =>
                ability.confirmed !== null &&
                read({ id: ability.confirmed.change, title: ability.name })
              }
            />
          ) : page === AGREEMENT ? (
            <AgreementSheet settings={settings} onEdit={() => edit(true)} />
          ) : page === CHANGES ? (
            <ChangesSheet onTerms={terms} />
          ) : page === PEOPLE ? (
            <PeopleSheet
              everyone={settings.everyone}
              reach={reach.isError ? null : reach.data?.find(({ code }) => code === service.code)}
            />
          ) : (
            <OverviewSheet
              settings={settings}
              stage={stage}
              use={use}
              onOpen={show}
              onTurn={turn}
              onReview={review}
              onReviewAll={reviewAll}
              onRead={() => show(AGREEMENT)}
              onEdit={() => edit(true)}
            />
          )}
        </FolioSheet>
      </FolioPage>

      {enabling && <EnableWindow settings={settings} onClose={() => enable(false)} />}
      {asked !== null && agreementIn(asked.body) && (
        <ReviewWindow
          {...(asked.change.kind === 'enable'
            ? { title: m.enable_title() }
            : { title: m.agreement_name(), says: serviceUpdate(service) })}
          action={asked.change.kind === 'enable' ? m.ai_enable() : m.reconfirm_apply()}
          service={service}
          // nothing waits for a change that is still to come
          abilities={service.state === 'paused' ? open : []}
          body={asked.body}
          pending={make.isPending}
          onConfirm={confirm}
          onClose={() => ask(null)}
        />
      )}
      <TermsDialog
        open={asked !== null && asked.body !== '' && !agreementIn(asked.body)}
        title={(shown?.change.kind === 'reconfirm' ? m.reconfirm_ability : m.open_ability)({
          name: about?.name ?? '',
        })}
        {...(shown?.change.kind === 'reconfirm' && about !== undefined
          ? { says: abilityUpdate(about), first: <Changes of={about} /> }
          : {})}
        body={agreement ? '' : (shown?.body ?? '')}
        declaration={shown?.change.kind === 'reconfirm' ? m.declare_terms() : m.declare_ability()}
        action={shown?.change.kind === 'reconfirm' ? m.reconfirm_apply() : m.ability_open()}
        pending={busy}
        onConfirm={confirm}
        onClose={() => ask(null)}
      />
      <Dialog
        open={asked !== null && asked.body === ''}
        onOpenChange={(next) => !next && ask(null)}
      >
        <DialogContent size="26rem" restfulFocus showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>
              {shown?.change.kind === 'enable'
                ? m.again_service()
                : m.again_ability({ name: about?.name ?? '' })}
            </DialogTitle>
          </DialogHeader>
          <DialogBody>
            <p {...stylex.props(styles.says)}>
              {again && source?.confirmed != null
                ? m.again_since({ day: when.day(Date.parse(source.confirmed.at)) })
                : m.again_unchanged()}{' '}
              {again && source?.confirmed != null && (
                <button
                  type="button"
                  onClick={() =>
                    read({
                      id: source.confirmed!.change,
                      title: shown.change.kind === 'enable' ? m.view_agreement() : source.name,
                    })
                  }
                  {...stylex.props(linkStyles.link)}
                >
                  {m.terms_view()}
                </button>
              )}
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => ask(null)}>
              {m.ai_cancel()}
            </Button>
            <Button disabled={make.isPending} onClick={confirm}>
              {shown?.change.kind === 'enable' ? m.ai_enable() : m.ability_open()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={stopping !== null}
        title={
          stoppedOne === undefined
            ? m.stop_serviceTitle()
            : m.stop_abilityTitle({ name: stoppedOne.name })
        }
        description={
          stoppedOne === undefined
            ? m.stop_serviceBody()
            : lastly == null || lastly === 0
              ? m.stop_abilityBody()
              : m.stop_abilityUsed({ count: lastly })
        }
        confirmLabel={stoppedOne === undefined ? m.ai_disable() : m.ability_closeKey()}
        cancelLabel={m.ai_cancel()}
        pending={make.isPending}
        tone="destructive"
        onConfirm={() => stopping !== null && make.mutate(stopping)}
        onCancel={() => stop(null)}
      />
      {details !== null && (
        <InstitutionDialog open={editing} details={details} onClose={() => edit(false)} />
      )}
      <ReadDialog terms={reading} onClose={() => read(null)} />
    </>
  )
}

export default function AiAssistPage() {
  usePageTitle(m.ai_title())
  const query = useApiQuery(llmApi)
  const failures = useLoadFailure()
  const settings = useQuery(query.llmFeatures.settings.queryOptions())
  return (
    <>
      <ScreenFill />
      {settings.data !== undefined ? (
        <Settings settings={settings.data} />
      ) : settings.isError ? (
        <FolioPage title={m.ai_title()} opened="">
          <FolioSheet>
            <FolioHead ruled page={m.ai_title()} title={m.view_overview()} />
            <FolioBody inset>
              <LoadFailure
                failure={failures.of(settings.error)}
                retrying={settings.isFetching}
                onRetry={() => void settings.refetch()}
              />
            </FolioBody>
          </FolioSheet>
        </FolioPage>
      ) : (
        <OverviewWaiting />
      )}
    </>
  )
}
