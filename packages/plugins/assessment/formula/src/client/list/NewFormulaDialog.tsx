import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Textarea } from '@qualy/ui/textarea'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { formulaApi } from '../api.ts'
import { formulaLanguages } from '../language/index.ts'
import { refusalWords } from '../words/refusal-words.ts'
import * as m from '#messages'

export function NewFormulaDialog({
  open,
  onClose,
  onCreated,
}: {
  readonly open: boolean
  readonly onClose: () => void
  readonly onCreated: (functionId: string) => void
}) {
  const query = useApiQuery(formulaApi)
  const api = useApi(formulaApi)
  const queryClient = useQueryClient()
  // only where there is something to choose is the choice shown
  const languages = formulaLanguages()
  const [chosen, setChosen] = useState<string | null>(null)
  const language = chosen ?? languages[0]?.id
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const reset = () => {
    setName('')
    setDescription('')
    setFailure(null)
  }
  const create = useApiMutation({
    mutationFn: () =>
      api.assessmentFormula.createFormulaFunction({
        payload: {
          name: name.trim(),
          language: language ?? '',
          ...(description.trim() === '' ? {} : { description: description.trim() }),
        },
      }),
    onMutate: () => setFailure(null),
    onSuccess: async (result: { function: { id: string } }) => {
      reset()
      await queryClient.invalidateQueries({ queryKey: query.assessmentFormula.key() })
      onCreated(result.function.id)
    },
    onError: (error) => setFailure(refusalWords(error)),
  })
  const ready = name.trim() !== '' && language !== undefined && !create.isPending
  const close = () => {
    reset()
    onClose()
  }
  return (
    <FormDialog
      open={open}
      title={m.list_new()}
      onClose={close}
      footer={
        <>
          <Button variant="outline" onClick={close}>
            {m.common_cancel()}
          </Button>
          <Button data-testid="formula-create" disabled={!ready} onClick={() => create.mutate()}>
            {m.create_confirm()}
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
              create.mutate()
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
            placeholder={m.field_descriptionPlaceholder()}
            onChange={(event) => setDescription(event.target.value)}
          />
        )}
      </Field>
      {languages.length < 2 ? null : (
        <Field label={m.field_language()} hint={m.field_languageHint()}>
          {(id) => (
            <Select value={language} onValueChange={setChosen}>
              <SelectTrigger id={id} data-testid="formula-language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {languages.map((one) => (
                  <SelectItem key={one.id} value={one.id}>
                    {one.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}
      {/* the same refusal every form in the product says under its fields */}
      <Feedback message={language === undefined ? m.compile_missing() : failure} />
    </FormDialog>
  )
}
