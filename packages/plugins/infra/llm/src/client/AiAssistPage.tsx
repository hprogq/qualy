'use client'
import { useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection, ConfirmDialog, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Card, CardEmpty, CardHead, DefListSkeleton, Screen, Status } from '@qualy/ui/screen'
import { Switch } from '@qualy/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import { ArrowRightIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@qualy/ui/dialog'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import type { CapabilityState, SettingsChange, SettingsView } from '../api.ts'
import { AbilityFacts } from './AbilityFacts.tsx'
import { llmApi } from './api.ts'
import { ChangeLog } from './ChangeLog.tsx'
import { conditionChanges } from './condition-changes.ts'
import { EnableAi } from './EnableAi.tsx'
import { FIELDS, InstitutionFields } from './InstitutionFields.tsx'
import { useSettingsChange, type DetailsField } from './settings-change.ts'
import { ReadDialog, TermsDialog, type Readable } from './Terms.tsx'
import { useReady } from './use-ready.ts'
import { When } from './When.tsx'
import * as m from '#messages'

// What an administrator decides about AI for the whole institution
// (§32.111): whether it is on, which abilities are open, who processes the
// data, and every change that was made. An institution that has never turned
// it on sees the way to do so instead.

const STACKED = '@media (max-width: 1099.98px)'
const styles = stylex.create({
  page: { display: 'flex', flexGrow: 1, flexDirection: 'column', gap: 20 },
  columns: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) minmax(17rem, 21rem)',
      [STACKED]: 'minmax(0, 1fr)',
    },
    alignItems: 'start',
    gap: 20,
  },
  column: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 20 },
  banner: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    paddingBlock: 16,
    borderRadius: 14,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 12%, ${tokens.surface})`,
  },
  bannerWords: {
    display: 'flex',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 320,
    minWidth: 0,
    flexDirection: 'column',
    gap: 8,
  },
  bannerTitle: { margin: 0, fontSize: 14, fontWeight: 600, color: tokens.warningForeground },
  moved: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 },
  was: { color: tokens.surfaceMutedForeground, textDecorationLine: 'line-through' },
  arrow: { flexShrink: 0, color: tokens.warningForeground },
  ability: {
    display: 'flex',
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'center',
    columnGap: 12,
    paddingInlineStart: 16,
    paddingInlineEnd: 8,
    paddingBlock: 14,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  words: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 3 },
  // all but the switch's own width on a phone, so what is asked of an
  // ability goes on a line under its words instead of squeezing them
  abilityWords: { flexBasis: { default: 0, [breakpoints.phone]: 'calc(100% - 72px)' } },
  review: {
    flexShrink: 0,
    order: { default: 0, [breakpoints.phone]: 1 },
    marginTop: { default: 0, [breakpoints.phone]: 10 },
  },
  held: { display: 'inline-flex', flexShrink: 0, borderRadius: 9999 },
  name: { fontSize: 14, fontWeight: 500 },
  purpose: { fontSize: 13, color: tokens.surfaceMutedForeground },
  data: { fontSize: 12, color: tokens.mutedForeground },
  warn: { fontSize: 13, color: tokens.warningForeground },
  hint: {
    margin: 0,
    paddingInline: 16,
    paddingBlock: 10,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    fontSize: 13,
    color: tokens.warningForeground,
  },
  provider: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    paddingInline: 16,
    paddingBlock: 14,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  providerName: { margin: 0, fontSize: 14, fontWeight: 500 },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'max-content minmax(0, 1fr)',
    columnGap: 16,
    rowGap: 4,
    margin: 0,
    fontSize: 13,
  },
  label: { color: tokens.mutedForeground },
  value: { margin: 0, overflowWrap: 'anywhere' },
  model: { display: 'flex', flexWrap: 'wrap', columnGap: 8 },
  details: { display: 'flex', flexDirection: 'column', gap: 14, margin: 0, padding: 16 },
  detail: { display: 'flex', flexDirection: 'column', gap: 2, fontSize: 14 },
  // the words of a heading's button end where the card's own do
  headAction: { marginBlock: -4, marginInlineEnd: -12 },
  detailLabel: { fontSize: 12, color: tokens.mutedForeground },
  again: { margin: 0, lineHeight: 1.7, color: tokens.surfaceMutedForeground },
  inline: {
    padding: 0,
    marginInlineStart: 4,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: tokens.foreground,
    font: 'inherit',
    textDecorationLine: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
})

export default function AiAssistPage() {
  const query = useApiQuery(llmApi)
  const failures = useLoadFailure()
  const read = useQuery(query.llmFeatures.settings.queryOptions())
  const settings = read.data
  // never confirmed under any terms: there is nothing here to manage yet
  if (settings !== undefined && !settings.service.enabled && settings.service.previous.length === 0)
    return settings.service.available ? (
      <EnableAi settings={settings} />
    ) : (
      <Screen title={m.ai_title()} description={m.ai_hint()}>
        <Card>
          <CardEmpty>{m.ai_unconfigured()}</CardEmpty>
        </Card>
      </Screen>
    )
  if (settings !== undefined) return <Settings settings={settings} />
  return (
    <Screen title={m.ai_title()} description={m.ai_hint()}>
      <AsyncSection
        pending={read.isPending}
        error={
          read.isError
            ? (read.error as { _tag?: string })._tag === 'LLM_TENANT_UNAVAILABLE'
              ? m.ai_unconfigured()
              : failures.of(read.error)
            : null
        }
        framed
        loadingLabel={m.ai_loading()}
        retryLabel={m.ai_retry()}
        onRetry={() => void read.refetch()}
        skeleton={
          <Card>
            <DefListSkeleton rows={5} />
          </Card>
        }
      >
        {null}
      </AsyncSection>
    </Screen>
  )
}

/** a change waiting for the reader's word, with what the server had to say about it */
interface Asked {
  readonly change: SettingsChange
  readonly names: readonly string[]
  readonly body: string
  readonly digest: string
}

function Settings({ settings }: { settings: SettingsView }) {
  const { service, capabilities, providers, details } = settings
  const list = useList()
  const [asked, ask] = useState<Asked | null>(null)
  const [stopping, stop] = useState<{
    readonly change: SettingsChange
    readonly name?: string
  } | null>(null)
  const [editing, edit] = useState(false)
  const [reading, readTerms] = useState<Readable | null>(null)
  const query = useApiQuery(llmApi)
  const { waiting, ready } = useReady()
  const readKept = (id: string, title: string) =>
    void ready(query.llmFeatures.snapshot.queryOptions({ params: { id } }), () =>
      readTerms({ id, title }),
    )
  const { preview, make } = useSettingsChange({
    onDone: () => {
      ask(null)
      stop(null)
    },
    // the text that moved is put up again as it now stands, with nothing ticked
    onStale: () => asked !== null && begin(asked.change, asked.names),
    onUnavailable: () => ask(null),
  })
  const on = service.state === 'on'
  const paused = service.state === 'paused'
  const busy = preview.isPending || make.isPending
  const held = on
    ? null
    : !service.available && service.enabled
      ? m.paused_unconfigured()
      : paused
        ? m.ability_heldPaused()
        : m.ability_heldOff()

  // the server is asked first: it says whether the terms have to be read again
  const begin = (change: SettingsChange, names: readonly string[] = []) =>
    preview.mutate(change, {
      onSuccess: (answer) => ask({ change, names, body: answer.body, digest: answer.digest }),
    })
  // The agreement as this institution confirmed it. One that confirmed the
  // terms before there was an agreement reads the one it would be asked to.
  const readAgreement = () => {
    const title = m.condition_agreement()
    if (service.confirmedBy !== null) return readKept(service.confirmedBy, title)
    preview.mutate(
      { kind: service.enabled ? 'reconfirm' : 'enable' },
      { onSuccess: (answer) => readTerms({ body: answer.body, title }) },
    )
  }
  const confirm = () => asked !== null && make.mutate({ ...asked.change, digest: asked.digest })

  const closed = capabilities.filter((x) => !x.enabled && x.available)
  const openAll = () =>
    begin(
      { kind: 'open', capabilities: closed.map((x) => x.code) },
      closed.map((x) => x.name),
    )
  // The record that keeps the terms a reopening goes back to. Several
  // abilities may answer to several records, and then there is no one text
  // to show.
  const sources = new Set(
    asked === null
      ? []
      : asked.change.kind === 'enable'
        ? [service.confirmedBy]
        : capabilities
            .filter((x) => asked.change.capabilities?.includes(x.code))
            .map((x) => x.confirmedBy),
  )
  const source = sources.size === 1 ? [...sources][0]! : null
  const since =
    asked?.change.kind === 'enable'
      ? service.lastConfirmedAt
      : asked?.change.capabilities?.length === 1
        ? (capabilities.find((x) => x.code === asked.change.capabilities![0])?.lastConfirmedAt ??
          null)
        : null

  return (
    <Screen
      title={m.ai_title()}
      description={m.ai_hint()}
      status={
        <Status tone={on ? 'ok' : paused ? 'warn' : 'plain'} data-testid="ai-state">
          {on ? m.ai_state_on() : paused ? m.ai_state_paused() : m.ai_state_off()}
        </Status>
      }
      actions={
        service.enabled ? (
          <Button variant="outline" onClick={() => stop({ change: { kind: 'disable' } })}>
            {m.ai_disable()}
          </Button>
        ) : (
          <Button disabled={busy || !service.available} onClick={() => begin({ kind: 'enable' })}>
            {m.ai_enable()}
          </Button>
        )
      }
    >
      <div {...stylex.props(styles.page)} data-testid="ai-settings">
        {paused && (
          <Paused service={service} busy={busy} onReview={() => begin({ kind: 'reconfirm' })} />
        )}
        <div {...stylex.props(styles.columns)}>
          <div {...stylex.props(styles.column)}>
            <Card>
              <CardHead title={m.ability_title()}>
                {on && capabilities.length > 1 && closed.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    {...stylex.props(styles.headAction)}
                    disabled={busy}
                    onClick={openAll}
                  >
                    {m.ability_openAll()}
                  </Button>
                )}
              </CardHead>
              {on && capabilities.length > 0 && !capabilities.some((x) => x.enabled) && (
                <p {...stylex.props(styles.hint)}>{m.ability_noneOpen()}</p>
              )}
              {capabilities.map((x) => (
                <Ability
                  key={x.code}
                  ability={x}
                  held={held}
                  busy={busy}
                  onReview={() => begin({ kind: 'reconfirm', capabilities: [x.code] }, [x.name])}
                  onOpen={() => begin({ kind: 'open', capabilities: [x.code] }, [x.name])}
                  onClose={() =>
                    stop({ change: { kind: 'close', capabilities: [x.code] }, name: x.name })
                  }
                />
              ))}
              {capabilities.length === 0 && <CardEmpty>{m.ability_none()}</CardEmpty>}
            </Card>
            <ChangeLog />
          </div>
          <div {...stylex.props(styles.column)}>
            <Card>
              <CardHead title={m.processing_title()}>
                {(service.confirmedBy !== null || service.available) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    {...stylex.props(styles.headAction)}
                    disabled={busy || waiting}
                    onClick={readAgreement}
                  >
                    {m.processing_read()}
                  </Button>
                )}
              </CardHead>
              {providers.map((x) => (
                <div
                  key={`${x.provider}:${x.recipientId}:${x.regionId}`}
                  {...stylex.props(styles.provider)}
                >
                  <div>
                    <h3 {...stylex.props(styles.providerName)}>{x.name}</h3>
                    {x.company !== '' && <span {...stylex.props(styles.data)}>{x.company}</span>}
                  </div>
                  <dl {...stylex.props(styles.facts)}>
                    <dt {...stylex.props(styles.label)}>{m.processing_region()}</dt>
                    <dd {...stylex.props(styles.value)}>{x.region}</dd>
                    <dt {...stylex.props(styles.label)}>{m.processing_model()}</dt>
                    <dd {...stylex.props(styles.value)}>
                      {x.models.map((model) => (
                        <span key={`${model.kind}:${model.name}`} {...stylex.props(styles.model)}>
                          <span>{model.name}</span>
                          <span {...stylex.props(styles.label)}>{model.label}</span>
                        </span>
                      ))}
                    </dd>
                    {providers.length > 1 && (
                      <>
                        <dt {...stylex.props(styles.label)}>{m.processing_uses()}</dt>
                        <dd {...stylex.props(styles.value)}>
                          {x.capabilities.length === capabilities.length
                            ? m.processing_all()
                            : list(
                                capabilities
                                  .filter((y) => x.capabilities.includes(y.code))
                                  .map((y) => y.name),
                              )}
                        </dd>
                      </>
                    )}
                  </dl>
                </div>
              ))}
              {providers.length === 0 && <CardEmpty>{m.ai_unconfigured()}</CardEmpty>}
            </Card>
            {details !== null && (
              <Card>
                <CardHead title={m.institution_title()}>
                  <Button
                    variant="ghost"
                    size="sm"
                    {...stylex.props(styles.headAction)}
                    onClick={() => edit(true)}
                  >
                    {m.institution_edit()}
                  </Button>
                </CardHead>
                <dl {...stylex.props(styles.details)}>
                  {FIELDS.map((x) => (
                    <div key={x.key} {...stylex.props(styles.detail)}>
                      <dt {...stylex.props(styles.detailLabel)}>{x.label()}</dt>
                      <dd {...stylex.props(styles.value)}>{details[x.key]}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            )}
          </div>
        </div>
      </div>

      {asked !== null && asked.body !== '' && (
        <TermsDialog
          key={asked.digest}
          title={
            asked.change.kind === 'enable'
              ? m.enable_title()
              : asked.change.kind === 'reconfirm'
                ? asked.names.length === 1
                  ? m.reconfirm_ability({ name: asked.names[0]! })
                  : m.reconfirm_service()
                : asked.names.length === 1
                  ? m.open_ability({ name: asked.names[0]! })
                  : m.open_abilities({ count: asked.names.length })
          }
          body={asked.body}
          declaration={
            asked.change.kind === 'open'
              ? m.declare_abilities({ count: asked.names.length })
              : asked.change.capabilities === undefined
                ? m.declare_agreement()
                : m.declare_terms()
          }
          action={
            asked.change.kind === 'enable'
              ? m.ai_enable()
              : asked.change.kind === 'open'
                ? m.ability_open()
                : m.reconfirm_apply()
          }
          pending={make.isPending}
          onConfirm={confirm}
          onClose={() => ask(null)}
        />
      )}

      <Dialog
        open={asked !== null && asked.body === '' && reading === null}
        onOpenChange={(next) => !next && ask(null)}
      >
        <DialogContent size="27rem" restfulFocus showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>
              {asked?.change.kind === 'enable'
                ? m.again_service()
                : asked?.names.length === 1
                  ? m.again_ability({ name: asked.names[0]! })
                  : m.again_abilities({ count: asked?.names.length ?? 0 })}
            </DialogTitle>
          </DialogHeader>
          <p {...stylex.props(styles.again)}>
            {since === null ? (
              m.again_unchanged()
            ) : (
              <>
                {m.again_sinceBefore()}
                <When at={since} />
                {m.again_sinceAfter()}
              </>
            )}
            {source !== null && (
              <button
                type="button"
                {...stylex.props(styles.inline)}
                disabled={waiting}
                onClick={() => readKept(source, m.change_snapshot())}
              >
                {m.again_read()}
              </button>
            )}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => ask(null)}>
              {m.ai_cancel()}
            </Button>
            <Button disabled={make.isPending} onClick={confirm}>
              {asked?.change.kind === 'enable' ? m.ai_enable() : m.ability_open()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={stopping !== null}
        title={
          stopping?.name === undefined
            ? m.stop_serviceTitle()
            : m.stop_abilityTitle({ name: stopping.name })
        }
        description={stopping?.name === undefined ? m.stop_serviceBody() : m.stop_abilityBody()}
        confirmLabel={stopping?.name === undefined ? m.ai_disable() : m.ability_close()}
        cancelLabel={m.ai_cancel()}
        pending={make.isPending}
        tone="destructive"
        onConfirm={() => stopping !== null && make.mutate(stopping.change)}
        onCancel={() => stop(null)}
      />

      {editing && details !== null && <EditDetails details={details} onClose={() => edit(false)} />}
      {reading !== null && <ReadDialog terms={reading} onClose={() => readTerms(null)} />}
    </Screen>
  )
}

/** the whole assistant waits: what moved, and the way to confirm it again */
function Paused({
  service,
  busy,
  onReview,
}: {
  service: CapabilityState
  busy: boolean
  onReview: () => void
}) {
  const list = useList()
  const changes = conditionChanges(service)
  return (
    <section {...stylex.props(styles.banner)} data-testid="ai-paused">
      <div {...stylex.props(styles.bannerWords)}>
        <h2 {...stylex.props(styles.bannerTitle)}>
          {service.available
            ? m.paused_title({ what: list(changes.map((x) => x.name)) })
            : m.paused_unconfigured()}
        </h2>
        {changes
          .filter((x) => x.before.length > 0 && x.after.length > 0)
          .map((x) => (
            <div key={x.kind} {...stylex.props(styles.moved)}>
              <span {...stylex.props(styles.was)}>{x.before.join(' ')}</span>
              <ArrowRightIcon
                role="img"
                aria-label={m.paused_becomes()}
                size={14}
                {...stylex.props(styles.arrow)}
              />
              <span {...stylex.props(styles.name)}>{x.after.join(' ')}</span>
            </div>
          ))}
      </div>
      {service.available && (
        <Button disabled={busy} onClick={onReview}>
          {m.paused_review()}
        </Button>
      )}
    </section>
  )
}

function Ability({
  ability,
  held,
  busy,
  onReview,
  onOpen,
  onClose,
}: {
  ability: CapabilityState
  /** why no ability can be opened or closed at the moment, if none can */
  held: string | null
  busy: boolean
  onReview: () => void
  onOpen: () => void
  onClose: () => void
}) {
  const list = useList()
  // told by the ability's own terms: with the assistant paused every one of
  // them reads as paused, and the banner has said why
  const stale = held === null && ability.enabled && ability.state === 'paused'
  const why = held ?? (!ability.enabled && !ability.available ? m.ability_unconfigured() : null)
  return (
    <div {...stylex.props(styles.ability)} data-testid="ai-ability" data-state={ability.state}>
      <div {...stylex.props(styles.words, styles.abilityWords)}>
        <span {...stylex.props(styles.name)}>{ability.name}</span>
        <span {...stylex.props(styles.purpose)}>{ability.purpose}</span>
        <AbilityFacts ability={ability} style={styles.data} />
        {!ability.available ? (
          <span {...stylex.props(styles.warn)}>{m.ability_unconfigured()}</span>
        ) : (
          stale && (
            <span {...stylex.props(styles.warn)}>
              {m.ability_paused({
                what: list(conditionChanges(ability).map((x) => x.name)),
              })}
            </span>
          )
        )}
      </div>
      {stale && ability.available && (
        <Button size="sm" disabled={busy} {...stylex.props(styles.review)} onClick={onReview}>
          {m.ability_review()}
        </Button>
      )}
      <Held why={why}>
        <Switch
          aria-label={ability.name}
          checked={ability.enabled}
          disabled={busy || why !== null}
          onCheckedChange={(next) => (next ? onOpen() : onClose())}
        />
      </Held>
    </div>
  )
}

/** A control that takes no pointer cannot say why, so what is around it does. */
function Held({ why, children }: { why: string | null; children: ReactNode }) {
  if (why === null) return children
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} {...stylex.props(styles.held)}>
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{why}</TooltipContent>
    </Tooltip>
  )
}

function EditDetails({
  details,
  onClose,
}: {
  details: NonNullable<SettingsView['details']>
  onClose: () => void
}) {
  const [value, set] = useState({ ...details })
  const [invalid, setInvalid] = useState<DetailsField | null>(null)
  const { make } = useSettingsChange({ onDone: onClose, onInvalid: setInvalid })
  const same = FIELDS.every((x) => value[x.key].trim() === details[x.key])
  return (
    <FormDialog
      open
      title={m.change_details()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.ai_cancel()}
          </Button>
          <Button
            disabled={same || make.isPending}
            onClick={() => make.mutate({ kind: 'details', details: value })}
          >
            {m.institution_save()}
          </Button>
        </>
      }
    >
      <InstitutionFields
        value={value}
        invalid={invalid}
        onChange={(next) => {
          setInvalid(null)
          set(next)
        }}
      />
    </FormDialog>
  )
}
