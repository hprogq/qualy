import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { Field } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { toast } from '@qualy/ui/toast'
import { useList } from '@qualy/web-i18n'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { TickCards } from '@qualy/web-table/tick-cards'
import { orgApi } from '../api.ts'
import { refusalWords } from '../refusal-words.ts'
import type { OrgShape } from '../shape.ts'
import * as m from '#messages'

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 16 },
  title: { fontWeight: 600 },
  acts: { display: 'flex', justifyContent: 'flex-end' },
})

/** a kind of unit, with where units of it may stand: without that none could be made */
export function NewType({
  shape,
  refresh,
  onMade,
}: {
  shape: OrgShape
  refresh: () => Promise<unknown>
  onMade: (typeId: string) => void
}) {
  const api = useApi(orgApi)
  const listed = useList()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [parents, setParents] = useState<readonly string[]>([])
  const [taken, setTaken] = useState<string | null>(null)
  const words = name.trim()
  const make = useApiMutation({
    mutationFn: () => api.org.createType({ payload: { name: words, parentTypeIds: [...parents] } }),
    onSuccess: ({ type }) => {
      toast.success(m.types_made({ name: type.name }))
      setOpen(false)
      setName('')
      setParents([])
      onMade(type.id)
    },
    onError: (error) => {
      if (error._tag === 'ORG_TYPE_CONFLICT') setTaken(words)
      else toast.error(refusalWords(error, listed))
    },
    onSettled: refresh,
  })
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button data-testid="type-new">
          <PlusIcon aria-hidden />
          {m.types_new()}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" width={380} aria-label={m.types_new()}>
        <form
          {...stylex.props(styles.form)}
          onSubmit={(event) => {
            event.preventDefault()
            if (words !== '' && !make.isPending) make.mutate()
          }}
        >
          <div {...stylex.props(styles.title)}>{m.types_new()}</div>
          <Field
            label={m.types_name()}
            required
            {...(taken !== null && taken === words ? { error: m.error_typeConflict() } : {})}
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
          <Field label={m.types_parents()} hint={m.types_parentsHint()}>
            {() => (
              <TickCards
                dense
                label={m.types_parents()}
                cards={shape.types.map((type) => ({
                  key: type.id,
                  name: type.name,
                  on: parents.includes(type.id),
                }))}
                onTurn={(id) =>
                  setParents((now) =>
                    now.includes(id) ? now.filter((one) => one !== id) : [...now, id],
                  )
                }
              />
            )}
          </Field>
          <div {...stylex.props(styles.acts)}>
            <Button type="submit" disabled={words === '' || make.isPending}>
              {m.types_make()}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}
