import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { UsersIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Feedback, Field, FormDialog, useSettledCheck } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { Input } from '@qualy/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { assertNever, useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { UnitField } from '@qualy/web-table/unit-field'
import { authApi } from '../../api.ts'
import { emailShaped, type PersonField } from './field-refusals.ts'
import { mayStand, pickedUnits, type PeopleFrame } from './frame.ts'
import * as m from '#messages'

// One more person: what kind they are, where they stand, and what they are
// known by - with how somebody of that kind comes in, which says what of it is
// needed.

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 18 },
  two: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 14,
    rowGap: 18,
  },
  ways: {
    display: 'grid',
    gridTemplateColumns: '18px minmax(0, 1fr)',
    columnGap: 10,
    paddingBlock: 12,
    paddingInline: 14,
    borderRadius: tokens.radiusLg,
    fontSize: 14,
    lineHeight: '21px',
    backgroundColor: tokens.surfaceInset,
  },
  glyph: { width: 17, height: 17, marginBlockStart: 2, color: tokens.mutedForeground },
  waysName: { fontWeight: 500 },
  way: { display: 'block', fontSize: 13, color: tokens.surfaceMutedForeground },
  another: {
    display: 'flex',
    marginInlineEnd: 'auto',
    alignItems: 'center',
    gap: 9,
    fontSize: 14,
    cursor: 'pointer',
  },
})

export function NewUser({
  frame,
  unitId: here,
  usual,
  onMade,
  onClose,
}: {
  frame: PeopleFrame
  /** the unit the list is of, where they most likely go */
  unitId: string | null
  /** the kind most of those in the list are of */
  usual: string | undefined
  onMade: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(authApi)
  const listed = useList()
  const number = useTerm(authTerms.businessNumber)
  const units = useMemo(() => pickedUnits(frame), [frame])
  const byId = useMemo(() => new Map(frame.units.map((unit) => [unit.id, unit])), [frame])
  const types = frame.userTypes.filter(({ assignable }) => assignable)
  // what most of them are, where somebody of that kind may stand at this unit
  const [typeId, setTypeId] = useState(() => {
    const fits = here === null ? types : types.filter((type) => mayStand(type, byId.get(here)))
    return (fits.find(({ id }) => id === usual) ?? fits[0] ?? types[0])?.id ?? ''
  })
  const type = types.find(({ id }) => id === typeId)
  const may = (id: string) => mayStand(type, byId.get(id)) && byId.get(id)?.manageable === true
  const [unitId, setUnitId] = useState<string | null>(() =>
    here !== null && may(here) ? here : null,
  )
  const [name, setName] = useState('')
  const [no, setNo] = useState('')
  const [email, setEmail] = useState('')
  const [another, setAnother] = useState(false)
  const [taken, setTaken] = useState<{ field: PersonField; said: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const shape = useSettledCheck(email, (next) =>
    emailShaped(next) ? null : m.person_emailInvalid(),
  )
  const ways = frame.ways.filter(({ takes }) => takes === null || takes.includes(typeId))
  const by = (field: 'email' | 'businessNo') => ways.some((way) => way.by === field)
  const kinds = frame.orgTypes.filter(({ id }) => type?.stands?.includes(id) === true)
  const create = useApiMutation({
    mutationFn: () =>
      api.identity.createUser({
        payload: {
          displayName: name.trim(),
          userTypeId: typeId,
          primaryOrgNodeId: unitId!,
          ...(no.trim() === '' ? {} : { businessNo: no.trim() }),
          ...(email.trim() === '' ? {} : { email: email.trim() }),
        },
      }),
    onMutate: () => {
      setTaken(null)
      setProblem(null)
    },
    onSuccess: async () => {
      toast.success(m.new_done({ name: name.trim() }))
      if (another) {
        setName('')
        setNo('')
        setEmail('')
      } else onClose()
      await onMade()
    },
    onError: (error) => {
      switch (error._tag) {
        case 'USER_CONFLICT':
          return setTaken({ field: 'businessNo', said: m.error_userConflict() })
        case 'USER_EMAIL_CONFLICT':
          return setTaken({ field: 'email', said: m.error_userEmailConflict() })
        case 'USER_TYPE_NOT_FOUND':
          return setProblem(m.error_userTypeNotFound())
        case 'USER_TYPE_DISABLED':
          return setProblem(m.error_userTypeDisabled())
        case 'USER_PLACEMENT_NOT_FOUND':
          return setProblem(m.error_userPlacementNotFound())
        case 'USER_TYPE_PLACEMENT_NOT_ALLOWED':
          return setProblem(m.error_userTypePlacementNotAllowed())
        default:
          assertNever(error)
      }
    },
  })
  const ready = name.trim() !== '' && type !== undefined && unitId !== null && emailShaped(email)
  return (
    <FormDialog
      open
      size="medium"
      title={m.users_new()}
      onClose={onClose}
      footer={
        <>
          <label {...stylex.props(styles.another)}>
            <Checkbox checked={another} onCheckedChange={(next) => setAnother(next === true)} />
            {m.new_another()}
          </label>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button type="submit" form="new-user" disabled={!ready || create.isPending}>
            {m.new_act()}
          </Button>
        </>
      }
    >
      <form
        id="new-user"
        {...stylex.props(styles.form)}
        onSubmit={(event) => {
          event.preventDefault()
          if (ready && !create.isPending) create.mutate()
        }}
      >
        <Feedback message={problem} />
        <div {...stylex.props(styles.two)}>
          <Field label={m.field_userType()} required>
            {(id, control) => (
              <Select
                value={typeId}
                onValueChange={(next) => {
                  setTypeId(next)
                  const chosen = types.find((one) => one.id === next)
                  if (unitId !== null && !mayStand(chosen, byId.get(unitId))) setUnitId(null)
                }}
              >
                <SelectTrigger id={id} {...control}>
                  <SelectValue placeholder={m.field_selectUserType()} />
                </SelectTrigger>
                <SelectContent>
                  {types.map((one) => (
                    <SelectItem key={one.id} value={one.id}>
                      {one.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label={m.people_unit()} required>
            {(id) => (
              <UnitField
                id={id}
                label={m.people_unit()}
                placeholder={m.people_choose()}
                units={units}
                chosen={unitId}
                may={may}
                why={(at) =>
                  mayStand(type, byId.get(at))
                    ? m.move_beyond()
                    : m.move_mayStand({
                        types: type?.name ?? '',
                        kinds: listed(kinds.map((kind) => kind.name)),
                      })
                }
                near={here === null ? [] : [here]}
                onChoose={setUnitId}
              />
            )}
          </Field>
          <Field label={m.field_personName()} required>
            {(id, control) => (
              <Input
                id={id}
                {...control}
                autoFocus
                // the browser takes a lone name for that of whoever is at the
                // keyboard, and offers to fill it in
                autoComplete="off"
                name="new-user-display-name"
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field
            label={number}
            {...(by('businessNo') ? { hint: m.new_forSignIn() } : {})}
            error={taken?.field === 'businessNo' ? taken.said : undefined}
          >
            {(id, control) => (
              <Input
                id={id}
                {...control}
                autoComplete="off"
                name="new-user-business-no"
                value={no}
                onChange={(event) => {
                  setNo(event.currentTarget.value)
                  if (taken?.field === 'businessNo') setTaken(null)
                }}
              />
            )}
          </Field>
        </div>
        <Field
          label={m.users_email()}
          hint={by('email') ? m.new_emailForSignIn() : m.new_emailForMail()}
          error={taken?.field === 'email' ? taken.said : (shape.error ?? undefined)}
        >
          {(id, control) => (
            <Input
              id={id}
              {...control}
              type="email"
              autoComplete="off"
              name="new-user-email"
              value={email}
              onBlur={shape.onBlur}
              onChange={(event) => {
                setEmail(event.currentTarget.value)
                if (taken?.field === 'email') setTaken(null)
              }}
            />
          )}
        </Field>
      </form>
      {type !== undefined && (
        <div data-testid="new-user-ways" {...stylex.props(styles.ways)}>
          <UsersIcon aria-hidden {...stylex.props(styles.glyph)} />
          <span>
            <span {...stylex.props(styles.waysName)}>
              {ways.length === 0
                ? m.new_noWays({ type: type.name })
                : m.new_ways({ type: type.name })}
            </span>
            {ways.map((way) => (
              <span key={way.id} {...stylex.props(styles.way)}>
                {way.by === 'businessNo'
                  ? m.new_wayNumber({ name: way.name, number })
                  : way.by === 'email'
                    ? m.new_wayEmail({ name: way.name })
                    : m.new_wayBinding({ name: way.name })}
              </span>
            ))}
          </span>
        </div>
      )}
    </FormDialog>
  )
}
