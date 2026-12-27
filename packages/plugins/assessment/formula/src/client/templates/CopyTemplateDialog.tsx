import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Textarea } from '@qualy/ui/textarea'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import type { FormulaTemplate } from '../../api.ts'
import { formulaApi } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'
import * as m from '#messages'

// Starting your own formula from somebody else's.
//
// The name is the reader's to choose, prefilled from the source rather than
// invented by the server: what they are about to own should be called what
// they mean to call it, and "copy of" is a word nobody asked for.

interface CopyTemplateProps {
  readonly open: boolean
  readonly template: Pick<FormulaTemplate, 'versionId' | 'functionName' | 'description'>
  readonly onClose: () => void
  readonly onCopied: (functionId: string) => void
}

export function CopyTemplateDialog(props: CopyTemplateProps) {
  // every opening begins from what the template is called
  const [opening, setOpening] = useState({ open: props.open, count: 0 })
  if (opening.open !== props.open) {
    setOpening({ open: props.open, count: opening.count + (props.open ? 1 : 0) })
  }
  return <Copying key={`${props.template.versionId}/${String(opening.count)}`} {...props} />
}

function Copying({ open, template, onClose, onCopied }: CopyTemplateProps) {
  const api = useApi(formulaApi)
  const query = useApiQuery(formulaApi)
  const queryClient = useQueryClient()
  const [name, setName] = useState(template.functionName)
  const [description, setDescription] = useState(template.description ?? '')
  const [failure, setFailure] = useState<string | null>(null)
  const copy = useApiMutation({
    mutationFn: () =>
      api.assessmentFormula.copyFormulaTemplate({
        params: { versionId: template.versionId },
        payload: {
          name: name.trim(),
          ...(description.trim() === '' ? {} : { description: description.trim() }),
        },
      }),
    onMutate: () => setFailure(null),
    onSuccess: async (result: { function: { id: string } }) => {
      await queryClient.invalidateQueries({ queryKey: query.assessmentFormula.key() })
      onCopied(result.function.id)
    },
    onError: (error) => setFailure(refusalWords(error)),
  })
  const ready = name.trim() !== '' && !copy.isPending
  return (
    <FormDialog
      open={open}
      title={m.templates_copyTitle()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            data-testid="template-copy-confirm"
            disabled={!ready}
            onClick={() => copy.mutate()}
          >
            {m.templates_copyConfirm()}
          </Button>
        </>
      }
    >
      <Field label={m.field_formulaName()} required>
        {(id) => (
          <Input
            id={id}
            value={name}
            maxLength={255}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing || !ready) return
              event.preventDefault()
              copy.mutate()
            }}
          />
        )}
      </Field>
      <Field label={m.field_description()}>
        {(id) => (
          <Textarea
            id={id}
            rows={3}
            value={description}
            maxLength={2000}
            onChange={(event) => setDescription(event.target.value)}
          />
        )}
      </Field>
      {/* the same refusal every form in the product says under its fields */}
      <Feedback message={failure} />
    </FormDialog>
  )
}
