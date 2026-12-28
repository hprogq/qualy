import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { Field, FormDialog, useSettledCheck } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioKey } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { authApi } from '../../api.ts'
import { LoginMethodGlyph } from '../../sign-in/glyph.tsx'
import type { EntranceKind } from './form-values.ts'
import { doorRefusalWords } from './refusal-words.ts'
import * as m from '#messages'

// A new door: of which kind, what it is called and where it answers. What its
// kind has to know is told on its own sheet, which opens as soon as there is
// one; it stays out of service until it has all of it. The address is asked
// for once and said to be for good, being in every sign-in link from then on.

const ADDRESS = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const styles = stylex.create({
  kinds: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    gap: 8,
  },
  kind: {
    display: 'grid',
    gridTemplateColumns: '20px minmax(0, 1fr)',
    alignItems: 'start',
    columnGap: 11,
    padding: 13,
    borderWidth: 0,
    borderRadius: 10,
    fontFamily: 'inherit',
    fontSize: 14,
    lineHeight: '20px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
    outline: 'none',
    cursor: 'pointer',
  },
  kindOn: {
    boxShadow: {
      default: `inset 0 0 0 1.5px ${tokens.foreground}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  name: { display: 'block', fontWeight: 600 },
  about: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  fields: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    alignItems: 'start',
    columnGap: 14,
    rowGap: 18,
  },
})

export function NewDoor({
  kinds,
  refresh,
  onMade,
}: {
  kinds: readonly EntranceKind[]
  refresh: () => Promise<unknown>
  onMade: (doorId: string) => void
}) {
  const api = useApi(authApi)
  const [open, setOpen] = useState(false)
  const [type, setType] = useState('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  // an address another door answers at is the address's to mend
  const [taken, setTaken] = useState<string | null>(null)
  const kind = kinds.find((one) => one.type === type) ?? (kinds.length === 1 ? kinds[0] : undefined)
  const address = code.trim()
  const shape = useSettledCheck(code, (typed) =>
    ADDRESS.test(typed.trim()) ? null : m.doors_codeInvalid(),
  )
  const close = () => {
    setOpen(false)
    setType('')
    setName('')
    setCode('')
    setTaken(null)
  }
  const make = useApiMutation({
    mutationFn: () =>
      api.identity.createAuthProvider({
        payload: { type: kind!.type, code: address, name: name.trim() },
      }),
    onSuccess: async ({ id }) => {
      // the new door has to be among the ones there are before its sheet opens
      await refresh()
      close()
      onMade(id)
    },
    onError: (error) => {
      if (error._tag === 'AUTH_PROVIDER_CONFLICT') setTaken(address)
      else toast.error(doorRefusalWords(error))
    },
  })
  const ready = kind !== undefined && name.trim() !== '' && ADDRESS.test(address) && !make.isPending
  return (
    <>
      <FolioKey
        data-testid="door-new"
        icon={PlusIcon}
        label={m.doors_new()}
        onClick={() => setOpen(true)}
      />
      <FormDialog
        open={open}
        size="medium"
        restfulFocus
        title={m.doors_new()}
        description={m.doors_newSays()}
        onClose={close}
        footer={
          <>
            <Button variant="outline" onClick={close}>
              {commonMessages.action_cancel()}
            </Button>
            <Button disabled={!ready} onClick={() => make.mutate()}>
              {m.doors_make()}
            </Button>
          </>
        }
      >
        <Field label={m.doors_kind()} required>
          {() => (
            <div role="radiogroup" aria-label={m.doors_kind()} {...stylex.props(styles.kinds)}>
              {kinds.map((one) => (
                <button
                  key={one.type}
                  type="button"
                  role="radio"
                  aria-checked={kind?.type === one.type}
                  aria-label={one.label}
                  onClick={() => setType(one.type)}
                  {...stylex.props(styles.kind, kind?.type === one.type && styles.kindOn)}
                >
                  <LoginMethodGlyph code={one.type} name={one.label} icon={one.icon} />
                  <span>
                    <span {...stylex.props(styles.name)}>{one.label}</span>
                    {one.about !== null && <span {...stylex.props(styles.about)}>{one.about}</span>}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Field>
        <div {...stylex.props(styles.fields)}>
          <Field label={m.doors_name()} required hint={m.doors_nameHint()}>
            {(id) => (
              <Input
                id={id}
                value={name}
                maxLength={100}
                onChange={(event) => setName(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field
            label={m.doors_code()}
            required
            hint={m.doors_codeHint()}
            error={taken !== null && taken === address ? m.error_providerConflict() : shape.error}
          >
            {(id, control) => (
              <Input
                id={id}
                {...control}
                spellCheck={false}
                value={code}
                onBlur={shape.onBlur}
                onChange={(event) => setCode(event.currentTarget.value.toLowerCase())}
              />
            )}
          </Field>
        </div>
      </FormDialog>
    </>
  )
}
