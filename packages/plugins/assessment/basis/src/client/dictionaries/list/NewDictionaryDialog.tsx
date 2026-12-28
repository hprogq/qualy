import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { useApi, useApiMutation, useApiQuery, usePageNavigate } from '@qualy/web-runtime'
import { UnitField } from '@qualy/web-table/unit-field'
import { basisApi, type LibraryUnit } from '../../api.ts'
import * as m from '#messages'

function NewDictionaryForm({
  units,
  first,
  onClose,
}: {
  readonly units: readonly LibraryUnit[]
  readonly first: string | null
  readonly onClose: () => void
}) {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const navigate = usePageNavigate()
  const [chosen, setChosen] = useState(
    () => (units.find(({ id }) => id === first) ?? units[0])?.id ?? null,
  )
  const [name, setName] = useState('')
  const [nameColumn, setNameColumn] = useState(() => m.columns_name())
  const create = useApiMutation({
    mutationFn: (orgNodeId: string) =>
      assessmentBasis.createDictionary({
        payload: { orgNodeId, name: name.trim(), nameColumn: nameColumn.trim() },
      }),
    onSuccess: ({ dictionaryId }) => {
      onClose()
      navigate('assessment-basis/dictionary', { params: { dictionaryId } })
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.key() }),
  })
  const ready = chosen !== null && name.trim() !== '' && nameColumn.trim() !== ''
  const send = () => {
    if (ready && !create.isPending) create.mutate(chosen)
  }
  return (
    <FormDialog
      open
      restfulFocus
      title={m.dictionaries_new()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            disabled={!ready || create.isPending}
            onClick={send}
            data-testid="dictionary-make"
          >
            {m.dictionaries_make()}
          </Button>
        </>
      }
    >
      <form
        style={{ display: 'contents' }}
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <Field label={m.charter_name()} required>
          {(id) => (
            <Input
              id={id}
              value={name}
              maxLength={255}
              placeholder={m.dictionaries_namePlaceholder()}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        {units.length > 1 && (
          <Field label={m.charter_unit()} hint={m.import_unitHint()}>
            {(id) => (
              <UnitField
                id={id}
                label={m.charter_unit()}
                placeholder={m.import_unitPlaceholder()}
                units={units.map((one) => ({ ...one, many: 0, within: 0 }))}
                chosen={chosen}
                onChoose={setChosen}
              />
            )}
          </Field>
        )}
        <Field label={m.dictionaries_nameColumn()} hint={m.dictionaries_nameColumnHint()} required>
          {(id) => (
            <Input
              id={id}
              value={nameColumn}
              maxLength={63}
              placeholder={m.columns_namePlaceholder()}
              onChange={(event) => setNameColumn(event.target.value)}
            />
          )}
        </Field>
        <button type="submit" hidden />
      </form>
    </FormDialog>
  )
}

/** begins a dictionary: what it is called, which unit keeps it, and what its names are called */
export function NewDictionaryDialog({
  open,
  ...form
}: {
  readonly open: boolean
  readonly units: readonly LibraryUnit[]
  /** the unit that is open on the page, where it is one of them */
  readonly first: string | null
  readonly onClose: () => void
}) {
  return open ? <NewDictionaryForm {...form} /> : null
}
