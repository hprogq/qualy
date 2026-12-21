'use client'
import { assertNever, useLocale } from '@qualy/web-i18n'
import { useState } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useQuery } from '@qualy/web-runtime/query'
import * as stylex from '@stylexjs/stylex'
import {
  cursorPages,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  useRunApi,
} from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { AsyncSection, ConfirmDialog, Field } from '@qualy/ui/admin'
import {
  Card,
  CardEmpty,
  CardHead,
  CardHint,
  Cell,
  Screen,
  Status,
  Table,
  TableRow,
} from '@qualy/ui/screen'
import { Badge } from '@qualy/ui/badge'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { Input } from '@qualy/ui/input'
import { toast } from '@qualy/ui/toast'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@qualy/ui/dialog'
import { FeatureSettings } from './FeatureSettings.tsx'
import { llmApi } from './api.ts'
import * as m from '#messages'

// The institution's AI switch: where it stands, the details the notice
// carries, the notice itself with those details in it, and every notice
// that was confirmed. Turning AI on is reading the notice and ticking the
// box under it; nothing is confirmed that the reader did not see.

const styles = stylex.create({
  page: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    gap: { default: 20, [breakpoints.phone]: 16 },
  },
  status: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    paddingBlock: 16,
  },
  statusLine: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  quiet: { margin: 0, fontSize: 13, color: tokens.mutedForeground },
  blockers: { margin: 0, paddingInlineStart: 18, fontSize: 13, color: tokens.mutedForeground },
  form: {
    display: 'grid',
    gap: 14,
    gridTemplateColumns: {
      default: 'repeat(3, minmax(0, 1fr))',
      '@media (max-width: 899.98px)': 'minmax(0, 1fr)',
    },
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    paddingBlock: 16,
  },
  actions: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    paddingBottom: 16,
  },
  notice: {
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    paddingBlock: 16,
    fontSize: 14,
    lineHeight: 1.7,
  },
  noticeTitle: { margin: 0, fontSize: 16, fontWeight: 600 },
  facts: {
    display: 'grid',
    gridTemplateColumns: {
      default: '9rem minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 16,
    rowGap: 6,
    margin: 0,
  },
  factLabel: { color: tokens.mutedForeground },
  factValue: { margin: 0 },
  paragraph: { margin: 0 },
  heading: { margin: 0, fontSize: 14, fontWeight: 600 },
  sampleNote: {
    margin: 0,
    paddingInline: 12,
    paddingBlock: 8,
    borderRadius: 8,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 13,
  },
  agree: { display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 14 },
  body: { margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.7 },
})

type Details = { legalName: string; department: string; contact: string }
type Field = keyof Details
type Notice = {
  title: string
  version: string
  intro: string
  sampleNote: string | null
  facts: readonly { label: string; lines: readonly string[] }[]
  sections: readonly { heading: string; paragraphs: readonly string[] }[]
  declaration: string
}

const FIELD_ERROR = {
  legalName: m.error_legalName,
  department: m.error_department,
  contact: m.error_contact,
} as const

const BLOCKER = {
  'no-features': m.blocker_noFeatures,
  unconfigured: m.blocker_unconfigured,
  'operator-missing': m.blocker_operatorMissing,
} as const

const KIND = {
  enable: m.ai_kind_enable,
  reconfirm: m.ai_kind_reconfirm,
  update: m.ai_kind_update,
} as const

function NoticeView({ notice }: { notice: Notice }) {
  return (
    <div {...stylex.props(styles.notice)} data-testid="ai-notice">
      <h3 {...stylex.props(styles.noticeTitle)}>{notice.title}</h3>
      <p {...stylex.props(styles.quiet)}>{notice.version}</p>
      {notice.sampleNote !== null && (
        <p {...stylex.props(styles.sampleNote)}>{notice.sampleNote}</p>
      )}
      <p {...stylex.props(styles.paragraph)}>{notice.intro}</p>
      <dl {...stylex.props(styles.facts)}>
        {notice.facts.map((fact) => (
          <div key={fact.label} style={{ display: 'contents' }}>
            <dt {...stylex.props(styles.factLabel)}>{fact.label}</dt>
            <dd {...stylex.props(styles.factValue)}>
              {fact.lines.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      {notice.sections.map((section) => (
        <section key={section.heading}>
          <h4 {...stylex.props(styles.heading)}>{section.heading}</h4>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph} {...stylex.props(styles.paragraph)}>
              {paragraph}
            </p>
          ))}
        </section>
      ))}
    </div>
  )
}

export default function AiAssistPage() {
  const query = useApiQuery(llmApi)
  const api = useApi(llmApi)
  const run = useRunApi()
  const failures = useLoadFailure()
  const locale = useLocale()
  const queryClient = useQueryClient()
  const status = useQuery(query.llm.getTenantAi.queryOptions())
  const view = status.data

  // editing: which act the form is for, the details, the notice they produced
  const [mode, setMode] = useState<'enable' | 'update' | null>(null)
  const [details, setDetails] = useState<Details>({ legalName: '', department: '', contact: '' })
  const [invalid, setInvalid] = useState<Field | null>(null)
  const [preview, setPreview] = useState<{ notice: Notice; digest: string } | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [disabling, setDisabling] = useState(false)
  const [reading, setReading] = useState<string | null>(null)

  const date = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })

  const history = useInfiniteQuery({
    queryKey: [...query.llm.listTenantAiConfirmations.key({ query: {} }), 'pages'],
    queryFn: ({ pageParam }) =>
      run(
        api.llm.listTenantAiConfirmations({
          query: pageParam === undefined ? {} : { cursor: pageParam },
        }),
      ),
    ...cursorPages,
  })
  const confirmation = useQuery({
    ...query.llm.getTenantAiConfirmation.queryOptions({ params: { id: reading ?? '' } }),
    enabled: reading !== null,
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: query.llm.key() })
  const close = () => {
    setMode(null)
    setPreview(null)
    setAgreed(false)
    setInvalid(null)
  }
  const open = (next: 'enable' | 'update') => {
    if (view !== undefined) setDetails({ ...view.prefill })
    setMode(next)
    setPreview(null)
    setAgreed(false)
    setInvalid(null)
  }

  const showNotice = useApiMutation({
    mutationFn: (input: Details) => api.llm.previewTenantNotice({ payload: input }),
    onSuccess: (result) => {
      setPreview(result)
      setAgreed(false)
    },
    onError: (error) => {
      switch (error._tag) {
        case 'LLM_TENANT_DETAILS_INVALID':
          setInvalid(error.field)
          return
        case 'LLM_TENANT_UNAVAILABLE':
          toast.error(m.error_unavailable())
          return
        default:
          assertNever(error)
      }
    },
  })

  type Confirmed = { readonly details: Details; readonly digest: string }
  const confirmed = (mode: 'enable' | 'update') => {
    toast.success((mode === 'enable' ? m.ai_enabled : m.ai_updated)())
    close()
  }
  const refused = (
    error:
      | { readonly _tag: 'LLM_TENANT_DETAILS_INVALID'; readonly field: Field }
      | { readonly _tag: 'LLM_TENANT_NOTICE_CHANGED' }
      | { readonly _tag: 'LLM_TENANT_UNAVAILABLE' }
      | { readonly _tag: 'LLM_TENANT_NOT_ENABLED' },
  ) => {
    switch (error._tag) {
      case 'LLM_TENANT_DETAILS_INVALID':
        setPreview(null)
        setInvalid(error.field)
        return
      case 'LLM_TENANT_NOTICE_CHANGED':
        setPreview(null)
        toast.error(m.error_noticeChanged())
        return
      case 'LLM_TENANT_UNAVAILABLE':
        toast.error(m.error_unavailable())
        return
      case 'LLM_TENANT_NOT_ENABLED':
        toast.error(m.error_notEnabled())
        return
      default:
        assertNever(error)
    }
  }
  const enable = useApiMutation({
    mutationFn: (input: Confirmed) =>
      api.llm.enableTenantAi({ payload: { ...input, accepted: true } }),
    onSuccess: () => confirmed('enable'),
    onError: refused,
    onSettled: () => void refresh(),
  })
  const update = useApiMutation({
    mutationFn: (input: Confirmed) =>
      api.llm.updateTenantAiDetails({ payload: { ...input, accepted: true } }),
    onSuccess: () => confirmed('update'),
    onError: refused,
    onSettled: () => void refresh(),
  })
  const confirm = mode === 'update' ? update : enable

  const disable = useApiMutation({
    mutationFn: () => api.llm.disableTenantAi(),
    onSuccess: () => {
      toast.success(m.ai_disabled())
      setDisabling(false)
      close()
    },
    onSettled: () => void refresh(),
  })

  const state = view?.state
  const unavailable = view !== undefined && view.blockers.length > 0
  const items = history.data?.pages.flatMap((page) => page.items) ?? []

  return (
    <Screen title={m.ai_title()} description={m.ai_hint()}>
      <div {...stylex.props(styles.page)} data-testid="ai-assist-page">
        {view && <FeatureSettings prefill={view.prefill} />}
        <h3 {...stylex.props(styles.heading)}>{m.feature_existing()}</h3>
        <AsyncSection
          pending={status.isPending}
          error={status.isError ? failures.of(status.error) : null}
          framed
          loadingLabel={m.ai_loading()}
          retryLabel={m.ai_retry()}
          onRetry={() => void status.refetch()}
        >
          {view !== undefined && (
            <Card>
              <div {...stylex.props(styles.status)}>
                <div {...stylex.props(styles.statusLine)}>
                  <Status
                    tone={state === 'on' ? 'ok' : state === 'needs-confirmation' ? 'warn' : 'plain'}
                  >
                    {state === 'on'
                      ? m.ai_state_on()
                      : state === 'needs-confirmation'
                        ? m.ai_state_needsConfirmation()
                        : unavailable
                          ? m.ai_state_unavailable()
                          : m.ai_state_off()}
                  </Status>
                  {view.environment === 'development' && <Badge>{m.ai_development()}</Badge>}
                </div>
                <p {...stylex.props(styles.quiet)}>
                  {state === 'on' && view.current !== null
                    ? m.ai_statusOn({
                        date: date.format(new Date(view.current.confirmedAt)),
                        name: view.current.confirmedBy.displayName,
                      })
                    : state === 'needs-confirmation'
                      ? m.ai_statusNeedsConfirmation()
                      : m.ai_statusOff()}
                </p>
                {view.sample && <p {...stylex.props(styles.quiet)}>{m.ai_developmentHint()}</p>}
                {unavailable && state === 'off' && (
                  <ul {...stylex.props(styles.blockers)} data-testid="ai-blockers">
                    {view.blockers.map((blocker) => (
                      <li key={blocker}>{BLOCKER[blocker]()}</li>
                    ))}
                  </ul>
                )}
              </div>
              {mode === null && (
                <div {...stylex.props(styles.actions)}>
                  {state === 'on' && (
                    <Button variant="outline" onClick={() => open('update')}>
                      {m.ai_updateDetails()}
                    </Button>
                  )}
                  {state !== 'off' && (
                    <Button variant="outline" onClick={() => setDisabling(true)}>
                      {m.ai_disable()}
                    </Button>
                  )}
                  {state !== 'on' && !unavailable && (
                    <Button onClick={() => open('enable')}>
                      {state === 'needs-confirmation' ? m.ai_reconfirm() : m.ai_enable()}
                    </Button>
                  )}
                </div>
              )}
            </Card>
          )}
        </AsyncSection>

        {mode !== null && preview === null && (
          <Card>
            <CardHead title={m.ai_detailsTitle()} />
            <CardHint>{m.ai_detailsHint()}</CardHint>
            <div {...stylex.props(styles.form)}>
              {(
                [
                  ['legalName', m.field_legalName(), m.field_legalNameHint()],
                  ['department', m.field_department(), undefined],
                  ['contact', m.field_contact(), m.field_contactHint()],
                ] as const
              ).map(([field, label, hint]) => (
                <Field
                  key={field}
                  label={label}
                  hint={hint}
                  required
                  error={invalid === field ? FIELD_ERROR[field]() : undefined}
                >
                  {(id) => (
                    <Input
                      id={id}
                      value={details[field]}
                      maxLength={field === 'department' ? 60 : 120}
                      onChange={(event) => {
                        const value = event.currentTarget.value
                        setDetails((before) => ({ ...before, [field]: value }))
                        if (invalid === field) setInvalid(null)
                      }}
                    />
                  )}
                </Field>
              ))}
            </div>
            <div {...stylex.props(styles.actions)}>
              <Button variant="outline" onClick={close}>
                {m.ai_cancel()}
              </Button>
              <Button disabled={showNotice.isPending} onClick={() => showNotice.mutate(details)}>
                {m.ai_preview()}
              </Button>
            </div>
          </Card>
        )}

        {mode !== null && preview !== null && (
          <Card>
            <NoticeView notice={preview.notice} />
            <div {...stylex.props(styles.notice)}>
              <label {...stylex.props(styles.agree)}>
                <Checkbox
                  checked={agreed}
                  onCheckedChange={setAgreed}
                  data-testid="ai-declaration"
                />
                <span>{preview.notice.declaration}</span>
              </label>
            </div>
            <div {...stylex.props(styles.actions)}>
              <Button variant="outline" onClick={() => setPreview(null)}>
                {m.ai_back()}
              </Button>
              <Button variant="outline" onClick={close}>
                {m.ai_cancel()}
              </Button>
              <Button
                disabled={!agreed || confirm.isPending}
                onClick={() => confirm.mutate({ details, digest: preview.digest })}
              >
                {(mode === 'enable' ? m.ai_confirmEnable : m.ai_confirmUpdate)()}
              </Button>
            </div>
          </Card>
        )}

        <Card>
          <CardHead title={m.ai_historyTitle()} />
          <AsyncSection
            pending={history.isPending}
            error={history.isError ? failures.of(history.error) : null}
            loadingLabel={m.ai_loading()}
            retryLabel={m.ai_retry()}
            onRetry={() =>
              void (history.isFetchNextPageError ? history.fetchNextPage() : history.refetch())
            }
          >
            {items.length === 0 ? (
              <CardEmpty>{m.ai_historyEmpty()}</CardEmpty>
            ) : (
              <Table columns="minmax(0, 1.2fr) minmax(0, 0.8fr) minmax(0, 1fr) 6rem 5rem">
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <Cell>{date.format(new Date(item.confirmedAt))}</Cell>
                    <Cell>{KIND[item.kind]()}</Cell>
                    <Cell>{item.confirmedBy.displayName}</Cell>
                    <Cell>
                      {item.endReason === null
                        ? m.ai_current()
                        : (item.endReason === 'disabled'
                            ? m.ai_ended_disabled
                            : m.ai_ended_superseded)()}
                    </Cell>
                    <Cell>
                      <Button variant="ghost" size="sm" onClick={() => setReading(item.id)}>
                        {m.ai_view()}
                      </Button>
                    </Cell>
                  </TableRow>
                ))}
              </Table>
            )}
            {history.hasNextPage && (
              <div {...stylex.props(styles.actions)}>
                <Button
                  variant="outline"
                  disabled={history.isFetchingNextPage}
                  onClick={() => void history.fetchNextPage()}
                >
                  {m.ai_more()}
                </Button>
              </div>
            )}
          </AsyncSection>
        </Card>
      </div>

      <ConfirmDialog
        open={disabling}
        title={m.ai_disableTitle()}
        description={m.ai_disableBody()}
        confirmLabel={m.ai_disableConfirm()}
        cancelLabel={m.ai_cancel()}
        pending={disable.isPending}
        tone="destructive"
        onConfirm={() => disable.mutate()}
        onCancel={() => setDisabling(false)}
      />

      <Dialog
        open={reading !== null}
        onOpenChange={(next) => {
          if (!next) setReading(null)
        }}
      >
        <DialogContent size="46rem">
          <DialogHeader>
            <DialogTitle>{m.ai_historyTitle()}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            {confirmation.data !== undefined && (
              <pre {...stylex.props(styles.body)} data-testid="ai-confirmation-body">
                {confirmation.data.body}
              </pre>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReading(null)}>
              {m.ai_close()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Screen>
  )
}
