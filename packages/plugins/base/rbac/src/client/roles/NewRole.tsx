import { useState } from 'react'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Segmented } from '@qualy/ui/screen'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { accessApi } from '../api.ts'
import { roleRefusalWords } from '../rules/refusal-words.ts'
import { isKept, type Role, type RoleKind, type RoleRules } from '../rules/role-rules.ts'
import * as m from '#messages'

/** a select cannot hold nothing as a value, so none needs a word */
const NONE = 'none'

/** a role to be made: from nothing, with what another may do, or after another in everything */
export function NewRole({
  rules,
  after,
  kind: begun,
  refresh,
  onMade,
  onClose,
}: {
  rules: RoleRules
  /** the one it is a copy of */
  after?: Role | undefined
  kind: RoleKind
  refresh: () => Promise<unknown>
  onMade: (roleId: string) => void
  onClose: () => void
}) {
  const api = useApi(accessApi)
  const [kind, setKind] = useState<RoleKind>(after?.kind ?? begun)
  const [name, setName] = useState(after === undefined ? '' : m.role_copyOf({ name: after.name }))
  const [description, setDescription] = useState('')
  const [like, setLike] = useState(NONE)
  const [taken, setTaken] = useState<string | null>(null)
  const words = name.trim()
  const says = description.trim()
  const others = rules.roles.filter((role) => role.kind === kind && !isKept(role))
  const from = after?.id ?? (like === NONE ? undefined : like)
  const make = useApiMutation({
    mutationFn: () =>
      api.access.createRole({
        payload: {
          name: words,
          kind,
          ...(says === '' ? {} : { description: says }),
          ...(from === undefined ? {} : { like: { roleId: from, whole: after !== undefined } }),
        },
      }),
    onSuccess: async ({ id }) => {
      // the new role has to be among the ones there are before its page opens
      await refresh()
      toast.success(m.role_made({ name: words }))
      onClose()
      onMade(id)
    },
    onError: (error) => {
      if (error._tag === 'ROLE_CONFLICT') setTaken(words)
      else toast.error(roleRefusalWords(error))
    },
  })
  return (
    <FormDialog
      open
      title={after === undefined ? m.role_new() : m.role_copyTitle({ name: after.name })}
      {...(after === undefined ? {} : { description: m.role_copySays({ name: after.name }) })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button disabled={words === '' || make.isPending} onClick={() => make.mutate()}>
            {m.role_make()}
          </Button>
        </>
      }
    >
      {after === undefined && (
        <Field
          label={m.role_reach()}
          hint={kind === 'org' ? m.role_kindOrgSays() : m.role_kindTenantSays()}
        >
          {() => (
            <Segmented
              label={m.role_reach()}
              value={kind}
              onChange={(next) => {
                setKind(next as RoleKind)
                setLike(NONE)
              }}
              options={[
                { value: 'org', label: m.roles_orgGroup() },
                { value: 'tenant', label: m.roles_tenantGroup() },
              ]}
            />
          )}
        </Field>
      )}
      <Field
        label={m.role_name()}
        required
        {...(taken !== null && taken === words ? { error: m.error_roleConflict() } : {})}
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
      <Field label={m.role_description()}>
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
      {after === undefined && others.length > 0 && (
        <Field label={m.role_beginWith()}>
          {(id) => (
            <Select value={like} onValueChange={setLike}>
              <SelectTrigger id={id}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{m.role_beginNone()}</SelectItem>
                {others.map((role) => (
                  <SelectItem key={role.id} value={role.id}>
                    {m.role_beginLike({ name: role.name })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}
    </FormDialog>
  )
}
