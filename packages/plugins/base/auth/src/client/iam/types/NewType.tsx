import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioKey } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { Switch } from '@qualy/ui/switch'
import { Textarea } from '@qualy/ui/textarea'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { TickCards } from '@qualy/web-table/tick-cards'
import { authApi } from '../../api.ts'
import { typeRefusalWords } from './refusal-words.ts'
import type { TypeRules } from './type-rules.ts'
import * as m from '#messages'

const styles = stylex.create({
  anywhere: {
    display: 'flex',
    minHeight: 32,
    alignItems: 'center',
    gap: 10,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    cursor: 'pointer',
  },
})

const turn = (held: readonly string[], id: string) =>
  held.includes(id) ? held.filter((one) => one !== id) : [...held, id]

/** a kind of person, with where its people may stand and how they sign in */
export function NewType({
  rules,
  refresh,
  onMade,
}: {
  rules: TypeRules
  refresh: () => Promise<unknown>
  onMade: (userTypeId: string) => void
}) {
  const api = useApi(authApi)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [anywhere, setAnywhere] = useState(false)
  const [kinds, setKinds] = useState<readonly string[]>([])
  const [doors, setDoors] = useState<readonly string[]>([])
  const [taken, setTaken] = useState<string | null>(null)
  const words = name.trim()
  const close = () => {
    setOpen(false)
    setName('')
    setDescription('')
    setAnywhere(false)
    setKinds([])
    setDoors([])
    setTaken(null)
  }
  const make = useApiMutation({
    mutationFn: () =>
      api.identity.createUserType({
        payload: {
          name: words,
          ...(description.trim() === '' ? {} : { description: description.trim() }),
          placementPolicy: anywhere
            ? { mode: 'unrestricted' }
            : { mode: 'allow-list', orgTypeIds: [...kinds] },
          ...(doors.length === 0 ? {} : { providerIds: [...doors] }),
        },
      }),
    onSuccess: async ({ id }) => {
      // the new kind has to be among the ones there are before its page opens
      await refresh()
      toast.success(m.types_made({ name: words }))
      close()
      onMade(id)
    },
    onError: (error) => {
      if (error._tag === 'USER_TYPE_CONFLICT') setTaken(words)
      else toast.error(typeRefusalWords(error))
    },
  })
  const ready = words !== '' && (anywhere || kinds.length > 0) && !make.isPending
  const { ways, orgTypes, capabilities } = rules
  return (
    <>
      <FolioKey
        data-testid="user-type-new"
        icon={PlusIcon}
        label={m.types_new()}
        onClick={() => setOpen(true)}
      />
      <FormDialog
        open={open}
        size="medium"
        title={m.types_new()}
        onClose={close}
        footer={
          <>
            <Button variant="outline" onClick={close}>
              {commonMessages.action_cancel()}
            </Button>
            <Button disabled={!ready} onClick={() => make.mutate()}>
              {m.types_make()}
            </Button>
          </>
        }
      >
        <Field
          label={m.types_name()}
          required
          {...(taken !== null && taken === words ? { error: m.error_userTypeConflict() } : {})}
        >
          {(id) => (
            <Input
              id={id}
              value={name}
              maxLength={100}
              onChange={(event) => setName(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field label={m.types_description()}>
          {(id) => (
            <Textarea
              id={id}
              rows={2}
              value={description}
              maxLength={500}
              onChange={(event) => setDescription(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field label={m.types_units()} required hint={m.types_unitsHint()}>
          {() => (
            <>
              <label {...stylex.props(styles.anywhere)}>
                <Switch
                  aria-label={m.types_anyUnitNew()}
                  checked={anywhere}
                  onCheckedChange={setAnywhere}
                />
                {m.types_anyUnitNew()}
              </label>
              {!anywhere && (
                <TickCards
                  dense
                  label={m.types_units()}
                  cards={orgTypes.map((kind) => ({
                    key: kind.id,
                    name: kind.name,
                    on: kinds.includes(kind.id),
                  }))}
                  onTurn={(id) => setKinds((now) => turn(now, id))}
                />
              )}
            </>
          )}
        </Field>
        {ways.length > 0 && (
          <Field label={m.types_ways()} hint={m.types_waysHint()}>
            {() => (
              <TickCards
                label={m.types_ways()}
                cards={ways.map((way) => ({
                  key: way.id,
                  name: way.name,
                  // a way open to everybody is open to this kind as well
                  on: way.everybody || doors.includes(way.id),
                  disabled: way.everybody || !capabilities.canArrangeWays,
                  why: way.everybody ? m.types_wayForAll() : undefined,
                }))}
                onTurn={(id) => setDoors((now) => turn(now, id))}
              />
            )}
          </Field>
        )}
      </FormDialog>
    </>
  )
}
