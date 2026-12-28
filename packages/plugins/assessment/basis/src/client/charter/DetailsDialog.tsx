import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { DatePicker } from '@qualy/ui/date-picker'
import { Input } from '@qualy/ui/input'
import { Textarea } from '@qualy/ui/textarea'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { useLocale } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { basisApi, type Edition } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'
import * as m from '#messages'

const styles = stylex.create({
  two: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    gap: 14,
  },
})

/** what is written of an edition besides its clauses */
export function DetailsDialog({
  charterId,
  edition,
  onClose,
}: {
  readonly charterId: string
  readonly edition: Edition
  readonly onClose: () => void
}) {
  const locale = useLocale()
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi)
  const queryClient = useQueryClient()
  const [title, setTitle] = useState(edition.title)
  const [code, setCode] = useState(edition.code ?? '')
  const [issuer, setIssuer] = useState(edition.issuer ?? '')
  const [from, setFrom] = useState(edition.effectiveOn)
  const [summary, setSummary] = useState(edition.summary ?? '')
  const [failure, setFailure] = useState<string | null>(null)
  const save = useApiMutation({
    mutationFn: () =>
      assessmentBasis.describeCharter({
        params: { charterId },
        payload: {
          revision: edition.revision,
          title: title.trim(),
          code: code.trim() || null,
          issuer: issuer.trim() || null,
          effectiveOn: from,
          summary: summary.trim() || null,
        },
      }),
    onMutate: () => setFailure(null),
    onSuccess: onClose,
    onError: (error) => setFailure(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentBasis.key() }),
  })
  return (
    <FormDialog
      open
      size="medium"
      restfulFocus
      title={m.details_title()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button disabled={title.trim() === '' || save.isPending} onClick={() => save.mutate()}>
            {m.common_save()}
          </Button>
        </>
      }
    >
      <Field label={m.charter_name()} required>
        {(id) => (
          <Input
            id={id}
            value={title}
            maxLength={255}
            onChange={(event) => setTitle(event.target.value)}
          />
        )}
      </Field>
      <div {...stylex.props(styles.two)}>
        <Field label={m.charter_code()}>
          {(id) => (
            <Input
              id={id}
              value={code}
              maxLength={127}
              placeholder={m.charter_codePlaceholder()}
              onChange={(event) => setCode(event.target.value)}
            />
          )}
        </Field>
        <Field label={m.charter_effective()}>
          {(id) => (
            <DatePicker
              id={id}
              value={from}
              onChange={setFrom}
              localeTag={locale}
              placeholder={m.charter_effectivePlaceholder()}
              clearLabel={m.charter_effectiveClear()}
            />
          )}
        </Field>
      </div>
      <Field label={m.charter_issuer()}>
        {(id) => (
          <Input
            id={id}
            value={issuer}
            maxLength={255}
            placeholder={m.charter_issuerPlaceholder()}
            onChange={(event) => setIssuer(event.target.value)}
          />
        )}
      </Field>
      <Field label={m.charter_summary()}>
        {(id) => (
          <Textarea
            id={id}
            rows={2}
            value={summary}
            maxLength={500}
            placeholder={m.charter_summaryPlaceholder()}
            onChange={(event) => setSummary(event.target.value)}
          />
        )}
      </Field>
      <Feedback message={failure} />
    </FormDialog>
  )
}
