'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { useApi, useApiQuery, useApiMutation } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Button } from '@qualy/ui/button'
import { Field } from '@qualy/ui/admin'
import { Card, Status } from '@qualy/ui/screen'
import { Input } from '@qualy/ui/input'
import { Checkbox } from '@qualy/ui/checkbox'
import { toast } from '@qualy/ui/toast'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@qualy/ui/dialog'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { llmApi } from './api.ts'
import * as m from '#messages'
const s = stylex.create({
  box: { padding: 20, display: 'grid', gap: 10 },
  row: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  grow: { flexGrow: 1 },
  quiet: { fontSize: 13, color: t.mutedForeground, lineHeight: 1.6 },
  line: {
    display: 'flex',
    gap: 10,
    alignItems: 'center',
    paddingBlock: 15,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: t.border,
  },
  body: { whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.8, overflowWrap: 'anywhere' },
  changes: {
    backgroundColor: t.surfaceMuted,
    borderRadius: 8,
    padding: 12,
    fontSize: 13,
    lineHeight: 1.8,
  },
  warn: { color: t.warningForeground },
})
const categories: Record<string, () => string> = {
  recipient: m.notice_factRecipient,
  region: m.notice_factLocation,
  operator: m.notice_factOperator,
  purpose: m.feature_purpose,
  data: m.feature_data,
  retention: m.feature_retention,
}
const category = (key: string) => key.split(':')[0]!
const display = (key: string) => categories[category(key)]?.() ?? m.feature_details()
type Details = { legalName: string; department: string; contact: string }
export function FeatureSettings({ prefill }: { prefill: Details }) {
  const query = useApiQuery(llmApi).llmFeatures
  const api = useApi(llmApi).llmFeatures
  const cache = useQueryClient()
  const features = useQuery(query.features.queryOptions())
  const [selected, select] = useState<string>()
  const [details, edit] = useState(prefill)
  const [disable, setDisable] = useState(false)
  const [agreed, agree] = useState(false)
  const target = features.data?.find((item) => item.code === selected)
  const fail = () => toast.error(m.feature_failed())
  const preview = useApiMutation({
    mutationFn: (code: string) => api.preview({ payload: { code, details } }),
    onError: fail,
  })
  const close = () => {
    select(undefined)
    agree(false)
    preview.reset()
  }
  const save = useApiMutation({
    mutationFn: (code: string) =>
      api.change({
        payload: disable
          ? { action: 'disable', code }
          : { action: 'confirm', code, details, accepted: true, digest: preview.data!.digest },
      }),
    onError: fail,
    onSuccess: () => {
      close()
      void cache.invalidateQueries({ queryKey: query.key() })
    },
  })
  if (!features.data)
    return features.isError ? (
      <Button onClick={() => void features.refetch()}>{m.ai_retry()}</Button>
    ) : null
  if (!features.data.length) return null
  return (
    <Card>
      <div {...stylex.props(s.box)} data-testid="feature-settings">
        <strong>{m.feature_manage()}</strong>
        <div {...stylex.props(s.quiet)}>{m.feature_hint()}</div>
        {features.data.map((item) => {
          const open = (off: boolean) => {
            edit(prefill)
            select(item.code)
            setDisable(off)
          }
          return (
            <div key={item.code} {...stylex.props(s.line)}>
              <Checkbox
                aria-label={item.name}
                checked={item.state !== 'off'}
                disabled={!item.available && item.state === 'off'}
                onCheckedChange={(v) => open(!v)}
              />
              <strong {...stylex.props(s.grow)}>{item.name}</strong>
              <Status
                tone={item.state === 'on' ? 'ok' : item.state === 'paused' ? 'warn' : 'plain'}
              >
                {!item.available
                  ? m.feature_config()
                  : item.state === 'on'
                    ? m.ai_state_on()
                    : item.state === 'off'
                      ? m.ai_state_off()
                      : m.feature_changed()}
              </Status>
              <Button
                size="sm"
                variant="outline"
                disabled={!item.available}
                onClick={() => open(false)}
              >
                {item.state === 'paused'
                  ? m.feature_review()
                  : item.state === 'off'
                    ? m.ai_enable()
                    : m.feature_details()}
              </Button>
            </div>
          )
        })}
      </div>
      <Dialog
        open={!!target}
        onOpenChange={(open) => {
          if (!open && !save.isPending) close()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{target?.name}</DialogTitle>
          </DialogHeader>
          {target && (
            <>
              <DialogBody>
                {disable ? (
                  m.feature_disable()
                ) : (
                  <div {...stylex.props(s.box)}>
                    <div {...stylex.props(s.changes)}>
                      {target.conditions.map((term) => (
                        <div key={term.key}>
                          {target.state !== 'off' && target.added.includes(term.key) && (
                            <strong {...stylex.props(s.warn)}>
                              {target.removed.some((old) => category(old) === category(term.key))
                                ? m.feature_replaced()
                                : m.feature_added()}
                              　
                            </strong>
                          )}
                          {display(term.key)}　{term.label}
                        </div>
                      ))}
                      {target.removed.map((key) => (
                        <div key={key}>
                          <strong>{m.feature_removed()}　</strong>
                          {display(key)}　{key.slice(key.indexOf(':') + 1)}
                        </div>
                      ))}
                    </div>
                    {preview.data ? (
                      <>
                        <div {...stylex.props(s.body)}>{preview.data.body}</div>
                        <label {...stylex.props(s.row)}>
                          <Checkbox checked={agreed} onCheckedChange={(v) => agree(v === true)} />
                          {m.feature_confirm()}
                        </label>
                      </>
                    ) : (
                      <>
                        <div {...stylex.props(s.quiet)}>{m.feature_contact()}</div>
                        {(
                          [
                            ['legalName', m.field_legalName()],
                            ['department', m.field_department()],
                            ['contact', m.field_contact()],
                          ] as const
                        ).map(([key, label]) => (
                          <Field key={key} required label={label}>
                            {(id) => (
                              <Input
                                id={id}
                                value={details[key]}
                                disabled={preview.isPending}
                                onChange={(e) => edit({ ...details, [key]: e.currentTarget.value })}
                              />
                            )}
                          </Field>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </DialogBody>
              <DialogFooter>
                <Button variant="ghost" disabled={save.isPending} onClick={close}>
                  {m.ai_cancel()}
                </Button>
                {!disable && !preview.data ? (
                  <Button disabled={preview.isPending} onClick={() => preview.mutate(target.code)}>
                    {m.ai_preview()}
                  </Button>
                ) : (
                  <Button
                    disabled={save.isPending || (!disable && !agreed)}
                    onClick={() => save.mutate(target.code)}
                  >
                    {disable ? m.ai_disable() : m.feature_apply()}
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
