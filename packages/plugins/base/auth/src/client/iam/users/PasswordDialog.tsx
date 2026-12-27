import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CopyIcon, RefreshCwIcon } from 'lucide-react'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { ToldNote } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { Segmented } from '@qualy/ui/screen'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { assertNever } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useRunApi } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { needsReauthentication, useReauthentication } from '../../account/Reauthentication.tsx'
import { authApi } from '../../api.ts'
import { usePasswordChecks } from '../../password/checks.ts'
import { PasswordChecklist } from '../../password/PasswordChecklist.tsx'
import * as m from '#messages'

// The password somebody signs in with, set for them: one made here, which is
// handed over, or one that was typed.

type Entrance = ApiResult<typeof authApi, 'identity', 'listUserEntrances'>['entrances'][number]

/** letters and digits nobody mistakes for one another when they are read out */
const LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** four groups of four, or as many more as the way in asks for */
const madeUp = (least: number): string => {
  const many = Math.max(4, Math.ceil((least + 1) / 5))
  const drawn = crypto.getRandomValues(new Uint32Array(many * 4))
  const letters = [...drawn].map((one) => LETTERS[one % LETTERS.length]!)
  return Array.from({ length: many }, (_, at) => letters.slice(at * 4, at * 4 + 4).join('')).join(
    '-',
  )
}

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 16 },
  made: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 48,
    alignItems: 'center',
    gap: 8,
    paddingInlineStart: 14,
    paddingInlineEnd: 8,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surfaceInset,
  },
  secret: {
    minWidth: 0,
    flexGrow: 1,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 15,
    letterSpacing: '0.02em',
    overflowWrap: 'anywhere',
  },
  once: { display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' },
})

export function PasswordDialog({
  userId,
  name,
  account,
  entrance,
  onSaved,
  onClose,
}: {
  userId: string
  name: string
  /** what they sign in with beside it */
  account: string
  entrance: Entrance
  onSaved: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(authApi)
  const run = useRunApi()
  const binding = entrance.binding?.mode === 'managed' ? entrance.binding : null
  const least = binding?.secret.minLength ?? 0
  const [way, setWay] = useState<'made' | 'typed'>('made')
  const [made, setMade] = useState(() => madeUp(least))
  const [typed, setTyped] = useState('')
  // good for one sign-in, at which they put their own in its place
  const [temporary, setTemporary] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // said in red once a press found something wrong, for as long as it is
  const [refused, setRefused] = useState(false)
  const checks = usePasswordChecks({
    password: way === 'typed' ? typed : '',
    min: least,
    max: binding?.secret.maxLength ?? Number.POSITIVE_INFINITY,
    scope: ['binding', userId, entrance.providerId],
    assess: (secret) =>
      run(
        api.identity.createUserAuthBindingAssessment({
          params: { userId, providerId: entrance.providerId },
          payload: { secret },
        }),
      ).then((answer) => answer.checks),
  })
  const reauthentication = useReauthentication(undefined)
  const save = useApiMutation({
    mutationFn: () =>
      api.identity.putUserAuthBinding({
        params: { userId, providerId: entrance.providerId },
        payload: { secret: way === 'made' ? made : typed, temporary },
      }),
    onMutate: () => setProblem(null),
    onSuccess: async () => {
      toast.success(m.password_done())
      onClose()
      await onSaved()
    },
    onError: (error) => {
      if (needsReauthentication(error)) return reauthentication.ask(() => save.mutate())
      switch (error._tag) {
        case 'AUTH_BINDING_CREDENTIAL_INVALID':
          // one that was typed is told what is wrong with it by the list under it
          setRefused(true)
          if (way === 'made') setProblem(m.error_bindingCredentialInvalid())
          return
        case 'AUTH_BINDING_AUDIENCE_EXCLUDED':
          return setProblem(m.error_bindingAudienceExcluded())
        case 'AUTH_BINDING_UNSUPPORTED':
          return setProblem(m.error_bindingUnsupported())
        case 'AUTH_BINDING_USER_FIELD_MISSING':
          return setProblem(m.error_bindingUserFieldMissing({ field: error.field }))
        case 'AUTH_DEMO_ACCOUNT_LOCKED':
          return setProblem(m.error_demoAccountLocked())
        case 'AUTH_PROVIDER_NOT_FOUND':
          return setProblem(m.error_providerNotFound())
        case 'AUTH_REAUTHENTICATION_REQUIRED':
          return setProblem(m.error_reauthenticationRequired())
        case 'SYSTEM_ACCOUNT_PROTECTED':
          return setProblem(m.error_systemAccountProtected())
        default:
          assertNever(error)
      }
    },
  })
  if (binding === null) return null
  const again = entrance.bound?.hasCredential === true
  const copy = () =>
    void navigator.clipboard
      ?.writeText(made)
      .then(() => toast.success(m.password_copied()))
      .catch(() => toast.error(m.password_copyFailed()))
  return (
    <>
      <FormDialog
        open
        restfulFocus
        title={again ? m.password_againTitle({ name }) : m.password_title({ name })}
        description={again ? m.password_againSays({ account }) : m.password_says({ account })}
        onClose={onClose}
        footer={
          <>
            <Button variant="outline" onClick={onClose}>
              {commonMessages.action_cancel()}
            </Button>
            <Button
              type="submit"
              form="person-password"
              disabled={save.isPending || (way === 'typed' && typed === '')}
            >
              {again ? m.password_again() : m.password_set()}
            </Button>
          </>
        }
      >
        <form
          id="person-password"
          {...stylex.props(styles.form)}
          onSubmit={(event) => {
            event.preventDefault()
            if (way === 'typed' && !checks.passable) return setRefused(true)
            save.mutate()
          }}
        >
          <Feedback message={problem} />
          <Segmented
            label={m.password_way()}
            value={way}
            onChange={(next) => setWay(next)}
            options={[
              { value: 'made', label: m.password_made() },
              { value: 'typed', label: m.password_typed() },
            ]}
          />
          {way === 'made' ? (
            <>
              <div {...stylex.props(styles.made)}>
                <span data-testid="made-password" {...stylex.props(styles.secret)}>
                  {made}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={m.password_another()}
                  title={m.password_another()}
                  onClick={() => setMade(madeUp(least))}
                >
                  <RefreshCwIcon aria-hidden />
                </Button>
                <Button variant="outline" size="sm" onClick={copy}>
                  <CopyIcon aria-hidden />
                  {m.password_copy()}
                </Button>
              </div>
              <ToldNote>{m.password_once()}</ToldNote>
            </>
          ) : (
            <>
              <Field
                label={binding.secret.label}
                {...(binding.secret.hint === null ? {} : { hint: binding.secret.hint })}
              >
                {(id) => (
                  <Input
                    id={id}
                    name="binding-secret"
                    type="password"
                    // never the browser's saved one: this is somebody else's account
                    autoComplete="new-password"
                    value={typed}
                    onChange={(event) => setTyped(event.currentTarget.value)}
                  />
                )}
              </Field>
              <PasswordChecklist
                checks={checks}
                password={typed}
                min={binding.secret.minLength}
                refused={refused}
              />
            </>
          )}
          <label {...stylex.props(styles.once)}>
            <Checkbox checked={temporary} onCheckedChange={(next) => setTemporary(next === true)} />
            {m.password_temporary()}
          </label>
        </form>
      </FormDialog>
      {reauthentication.dialog}
    </>
  )
}
