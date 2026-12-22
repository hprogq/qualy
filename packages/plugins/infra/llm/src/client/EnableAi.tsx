'use client'
import { useEffect, useState } from 'react'
import { keepPreviousData } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { Card, CardEmpty, CardHead, Screen } from '@qualy/ui/screen'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import type { InstitutionDetails, SettingsView } from '../api.ts'
import { llmApi } from './api.ts'
import { FIELDS, InstitutionFields } from './InstitutionFields.tsx'
import { filledIn, FIELD_ERROR, useSettingsChange, type DetailsField } from './settings-change.ts'
import { Declaration, TermsText } from './Terms.tsx'
import * as m from '#messages'

// The first time an institution turns AI on: who it is, what it opens, and
// the whole agreement with both of those in it, beside the form. The box is
// ticked under the agreement as it stands, so an edit to either takes the
// tick back until the new text is there to be read.

const NARROW = '@media (max-width: 1099.98px)'
const styles = stylex.create({
  columns: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(18rem, 1fr) minmax(0, 2fr)',
      [NARROW]: 'minmax(0, 1fr)',
    },
    alignItems: 'start',
    gap: 20,
  },
  column: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 20 },
  fields: { display: 'flex', flexDirection: 'column', gap: 16, padding: 16 },
  all: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' },
  ability: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    paddingInline: 16,
    paddingBlock: 14,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    cursor: 'pointer',
  },
  words: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 3 },
  name: { fontSize: 14, fontWeight: 500 },
  purpose: { fontSize: 13, color: tokens.surfaceMutedForeground },
  data: { fontSize: 12, color: tokens.mutedForeground },
  agreement: {
    height: { default: 'min(592px, 68dvh)', [breakpoints.phone]: '60dvh' },
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    paddingBlock: 24,
    outlineOffset: -2,
  },
  waiting: { display: 'grid', height: '100%', placeItems: 'center', textAlign: 'center' },
  foot: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingInline: 16,
    paddingBlock: 12,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
  },
})

const BLANK: InstitutionDetails = { legalName: '', department: '', contact: '' }

/** what was typed, once the typing has rested */
function useRested<T>(value: T, ms: number): T {
  const [rested, set] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => set(value), ms)
    return () => window.clearTimeout(timer)
  }, [value, ms])
  return rested
}

export function EnableAi({ settings }: { settings: SettingsView }) {
  const api = useApi(llmApi)
  const run = useRunApi()
  const list = useList()
  const offered = settings.capabilities.filter((x) => x.available)
  const [form, setForm] = useState<{
    readonly details: InstitutionDetails
    readonly capabilities: readonly string[]
  }>({
    details: settings.details ?? BLANK,
    capabilities: offered.length === 1 ? [offered[0]!.code] : [],
  })
  const [invalid, setInvalid] = useState<DetailsField | null>(null)
  // the digest of the text the box was ticked under
  const [agreed, agree] = useState<string | null>(null)
  const asked = useRested(form, 400)
  const ready = filledIn(asked.details) && asked.capabilities.length > 0
  const terms = useQuery({
    queryKey: ['llm', 'enable-preview', asked],
    queryFn: () => run(api.llmFeatures.previewSettings({ payload: { kind: 'enable', ...asked } })),
    enabled: ready,
    placeholderData: keepPreviousData,
    retry: false,
  })
  // the words on the screen are the ones for this form, and not the last one's
  const current = ready && form === asked && !terms.isPlaceholderData ? terms.data : undefined
  const refused = terms.error as { readonly _tag?: string; readonly field?: DetailsField } | null
  const wrong =
    invalid ?? (refused?._tag === 'LLM_TENANT_DETAILS_INVALID' ? (refused.field ?? null) : null)
  const again = () => {
    agree(null)
    void terms.refetch()
  }
  const { make } = useSettingsChange({
    onDone: () => {},
    onInvalid: setInvalid,
    onStale: again,
    onUnavailable: again,
  })
  const all = offered.length > 0 && form.capabilities.length === offered.length
  const missing = [
    ...FIELDS.filter((x) => form.details[x.key].trim() === '').map((x) => x.label()),
    ...(form.capabilities.length === 0 ? [m.enable_abilities()] : []),
  ]
  const choose = (capabilities: readonly string[]) => setForm({ ...form, capabilities })
  return (
    <Screen title={m.enable_title()} description={m.enable_hint()}>
      <div {...stylex.props(styles.columns)} data-testid="ai-enable">
        <div {...stylex.props(styles.column)}>
          <Card>
            <CardHead title={m.institution_title()} />
            <div {...stylex.props(styles.fields)}>
              <InstitutionFields
                value={form.details}
                invalid={wrong}
                onChange={(details) => {
                  setInvalid(null)
                  setForm({ ...form, details })
                }}
              />
            </div>
          </Card>
          <Card>
            <CardHead title={m.enable_abilities()}>
              {offered.length > 1 && (
                <label {...stylex.props(styles.all)}>
                  {m.enable_all()}
                  <Checkbox
                    checked={all ? true : form.capabilities.length > 0 ? 'indeterminate' : false}
                    onCheckedChange={() => choose(all ? [] : offered.map((x) => x.code))}
                  />
                </label>
              )}
            </CardHead>
            {offered.map((x) => (
              <label key={x.code} {...stylex.props(styles.ability)}>
                <span {...stylex.props(styles.words)}>
                  <span {...stylex.props(styles.name)}>{x.name}</span>
                  <span {...stylex.props(styles.purpose)}>{x.purpose}</span>
                  <span {...stylex.props(styles.data)}>
                    {m.ability_reads({ data: list(x.data) })}
                  </span>
                </span>
                <Checkbox
                  aria-label={x.name}
                  checked={form.capabilities.includes(x.code)}
                  onCheckedChange={(on) =>
                    choose(
                      offered
                        .map((y) => y.code)
                        .filter((code) =>
                          code === x.code ? on : form.capabilities.includes(code),
                        ),
                    )
                  }
                />
              </label>
            ))}
            {offered.length === 0 && <CardEmpty>{m.ability_none()}</CardEmpty>}
          </Card>
        </div>
        <Card>
          <div
            role="region"
            tabIndex={0}
            aria-label={m.condition_agreement()}
            aria-busy={ready && current === undefined}
            data-testid="ai-agreement"
            {...stylex.props(styles.agreement)}
          >
            {terms.data !== undefined ? (
              <TermsText>{terms.data.body}</TermsText>
            ) : (
              <div {...stylex.props(styles.waiting, styles.data)}>
                {terms.isFetching ? (
                  <Spinner aria-label={m.ai_loading()} />
                ) : wrong !== null ? (
                  FIELD_ERROR[wrong]()
                ) : terms.isError ? (
                  <Button variant="outline" onClick={() => void terms.refetch()}>
                    {m.ai_retry()}
                  </Button>
                ) : (
                  missing.length > 0 && m.enable_missing({ names: list(missing) })
                )}
              </div>
            )}
          </div>
          <div {...stylex.props(styles.foot)}>
            <Declaration
              checked={current !== undefined && agreed === current.digest}
              onChange={(on) => agree(on && current !== undefined ? current.digest : null)}
            >
              {m.declare_agreement()}
            </Declaration>
            <Button
              disabled={current === undefined || agreed !== current.digest || make.isPending}
              onClick={() =>
                current !== undefined &&
                make.mutate({ kind: 'enable', ...form, digest: current.digest })
              }
            >
              {m.ai_enable()}
            </Button>
          </div>
        </Card>
      </div>
    </Screen>
  )
}
