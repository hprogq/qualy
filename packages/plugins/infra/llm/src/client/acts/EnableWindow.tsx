import { useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { keepPreviousData } from '@tanstack/react-query'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import type { InstitutionDetails, SettingsView } from '../../api.ts'
import { llmApi } from '../api.ts'
import { FIELDS, InstitutionFields } from '../InstitutionFields.tsx'
import { type DetailsField, FIELD_ERROR, filledIn, useSettingsChange } from '../settings-change.ts'
import { AgreeWindow, NoText } from './AgreeWindow.tsx'
import * as m from '#messages'

// Turning AI on for the first time: who the institution is and what it opens,
// and beside them the agreement as those two make it.

const styles = stylex.create({
  title: { margin: 0, marginBlockEnd: 14, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  fields: { display: 'grid', gap: 16 },
  head: {
    display: 'flex',
    minHeight: 28,
    alignItems: 'center',
    marginBlockStart: 26,
    marginBlockEnd: 12,
  },
  headName: { margin: 0, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  all: {
    display: 'flex',
    alignItems: 'center',
    gap: 9,
    marginInlineStart: 'auto',
    paddingInlineEnd: 14,
    fontSize: 13,
    cursor: 'pointer',
  },
  choices: { display: 'grid', gap: 8 },
  choice: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) 16px',
    alignItems: 'center',
    columnGap: 14,
    paddingBlock: 12,
    paddingInline: 14,
    borderRadius: 10,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    transitionProperty: 'box-shadow',
    transitionDuration: '140ms',
    cursor: 'pointer',
  },
  chosen: { boxShadow: `inset 0 0 0 1.5px ${tokens.foreground}` },
  name: { display: 'block', fontWeight: 600, lineHeight: '22px' },
  purpose: {
    display: 'block',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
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

export function EnableWindow({
  settings,
  onClose,
}: {
  settings: SettingsView
  onClose: () => void
}) {
  const api = useApi(llmApi)
  const run = useRunApi()
  const list = useList()
  const offered = settings.capabilities.filter((one) => one.available)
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
    onDone: onClose,
    onInvalid: setInvalid,
    onStale: again,
    onUnavailable: again,
  })
  const all = offered.length > 0 && form.capabilities.length === offered.length
  const missing = FIELDS.filter(({ key }) => form.details[key].trim() === '').map(({ label }) =>
    label(),
  )
  const choose = (capabilities: readonly string[]) => setForm({ ...form, capabilities })
  return (
    <AgreeWindow
      title={m.enable_title()}
      about={m.enable_about()}
      first={
        <>
          <h3 {...stylex.props(styles.title)}>{m.institution_title()}</h3>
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
          <div {...stylex.props(styles.head)}>
            <h3 {...stylex.props(styles.headName)}>{m.enable_abilities()}</h3>
            {offered.length > 1 && (
              <label {...stylex.props(styles.all)}>
                {m.enable_all()}
                <Checkbox
                  checked={all ? true : form.capabilities.length > 0 ? 'indeterminate' : false}
                  onCheckedChange={() => choose(all ? [] : offered.map(({ code }) => code))}
                />
              </label>
            )}
          </div>
          <div {...stylex.props(styles.choices)}>
            {offered.map(({ code, name, purpose }) => {
              const chosen = form.capabilities.includes(code)
              return (
                <label key={code} {...stylex.props(styles.choice, chosen && styles.chosen)}>
                  <span>
                    <span {...stylex.props(styles.name)}>{name}</span>
                    <span {...stylex.props(styles.purpose)}>{purpose}</span>
                  </span>
                  <Checkbox
                    aria-label={name}
                    checked={chosen}
                    onCheckedChange={(on) =>
                      choose(
                        offered
                          .map((one) => one.code)
                          .filter((one) => (one === code ? on : form.capabilities.includes(one))),
                      )
                    }
                  />
                </label>
              )
            })}
          </div>
        </>
      }
      text={terms.data?.body}
      stale={current === undefined}
      waits={ready && terms.isFetching}
      asks={
        wrong !== null ? (
          <NoText says={FIELD_ERROR[wrong]()} />
        ) : terms.isError ? (
          <NoText says={m.enable_unread()}>
            <Button variant="outline" onClick={() => void terms.refetch()}>
              {m.ai_retry()}
            </Button>
          </NoText>
        ) : (
          <NoText
            says={
              missing.length > 0
                ? m.enable_missing({ names: list(missing) })
                : form.capabilities.length === 0
                  ? m.enable_missingAbility()
                  : m.ai_loading()
            }
          />
        )
      }
      ready={current !== undefined}
      agreed={current !== undefined && agreed === current.digest}
      onAgree={(on) => agree(on && current !== undefined ? current.digest : null)}
      action={m.ai_enable()}
      pending={make.isPending}
      onConfirm={() =>
        current !== undefined && make.mutate({ kind: 'enable', ...form, digest: current.digest })
      }
      onClose={onClose}
    />
  )
}
