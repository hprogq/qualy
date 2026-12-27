import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { Field } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { linkStyles } from '@qualy/ui/link-styles'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Textarea } from '@qualy/ui/textarea'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useList } from '@qualy/web-i18n'
import { PageLink, useApi, useApiMutation } from '@qualy/web-runtime'
import { orgApi } from '../api.ts'
import { refusalWords } from '../refusal-words.ts'
import { childTypesOf, type OrgNode, type OrgShape } from '../shape.ts'
import type { OnAct } from './acts.ts'
import { MOST_AT_ONCE, namesRepeated, spreadNames } from './spread-names.ts'
import * as m from '#messages'

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 16 },
  title: { fontWeight: 600 },
  under: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  acts: { display: 'flex', alignItems: 'center', gap: 12 },
  spring: { flexGrow: 1 },
  small: { fontSize: 14 },
})

/** the units right under one, as many as somebody writes down */
export function NewUnits({
  shape,
  parent,
  refresh,
  outlined = false,
  onAct,
}: {
  shape: OrgShape
  parent: OrgNode
  refresh: () => Promise<unknown>
  /** it is not the first key of the page */
  outlined?: boolean
  onAct: OnAct
}) {
  const api = useApi(orgApi)
  const listed = useList()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const types = childTypesOf(shape, parent.orgTypeId)
  const children = shape.childrenOf.get(parent.id) ?? []
  const [chosen, setChosen] = useState<string | null>(null)
  // what stands there already is what is most likely to be added to
  const typeId =
    types.find(({ id }) => id === chosen)?.id ??
    types.find(({ id }) => id === children.at(-1)?.orgTypeId)?.id ??
    types[0]?.id
  const names = spreadNames(text)
  const repeated = namesRepeated(names, new Set(children.map(({ name }) => name)))
  const problem =
    names.length > MOST_AT_ONCE
      ? m.new_tooMany({ most: MOST_AT_ONCE })
      : repeated.length > 0
        ? m.new_repeated({ names: listed(repeated.slice(0, 5)) })
        : names.some((name) => name.length > 255)
          ? m.new_tooLong()
          : undefined
  const make = useApiMutation({
    mutationFn: () =>
      api.org.createNodes({
        payload: { parentId: parent.id, orgTypeId: typeId!, names: [...names] },
      }),
    onSuccess: ({ nodes }) => {
      toast.success(
        nodes.length === 1
          ? m.new_madeOne({ name: nodes[0]!.name })
          : m.new_made({ count: nodes.length }),
      )
      setOpen(false)
      setText('')
    },
    onError: (error) => {
      toast.error(refusalWords(error, listed))
    },
    onSettled: refresh,
  })
  const ready = names.length > 0 && problem === undefined && typeId !== undefined
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant={outlined ? 'outline' : 'default'} data-testid="unit-new">
          <PlusIcon aria-hidden />
          {m.new_title()}
        </Button>
      </PopoverTrigger>
      <PopoverContent align={outlined ? 'center' : 'end'} width={380} aria-label={m.new_title()}>
        {types.length === 0 ? (
          <div {...stylex.props(styles.form)}>
            <div {...stylex.props(styles.title)}>{m.new_noType()}</div>
            <div {...stylex.props(styles.under)}>
              {m.new_noTypeSays({ type: shape.typeById.get(parent.orgTypeId)?.name ?? '' })}
            </div>
            <PageLink
              page="org/types"
              search={{ type: parent.orgTypeId }}
              className={stylex.props(linkStyles.link, styles.small).className}
            >
              {m.new_toTypes()}
            </PageLink>
          </div>
        ) : (
          <form
            {...stylex.props(styles.form)}
            onSubmit={(event) => {
              event.preventDefault()
              if (ready && !make.isPending) make.mutate()
            }}
          >
            <div>
              <div {...stylex.props(styles.title)}>{m.new_title()}</div>
              <div {...stylex.props(styles.under)}>{m.new_under({ name: parent.name })}</div>
            </div>
            <Field label={m.type()}>
              {(id) => (
                <Select value={typeId ?? ''} onValueChange={setChosen}>
                  <SelectTrigger id={id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {types.map((type) => (
                      <SelectItem key={type.id} value={type.id}>
                        {type.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field
              required
              label={m.unitName()}
              hint={m.new_hint({ run: '{1-10}' })}
              {...(problem === undefined ? {} : { error: problem })}
            >
              {(id) => (
                <Textarea
                  id={id}
                  rows={4}
                  value={text}
                  onChange={(event) => setText(event.currentTarget.value)}
                />
              )}
            </Field>
            {names.length > 1 && problem === undefined && (
              <div role="status" {...stylex.props(styles.under)}>
                {m.new_willMake({
                  count: names.length,
                  first: names[0]!,
                  last: names.at(-1)!,
                })}
              </div>
            )}
            <div {...stylex.props(styles.acts)}>
              <button
                type="button"
                {...stylex.props(linkStyles.link, styles.small)}
                onClick={() => {
                  setOpen(false)
                  onAct({ kind: 'copy', ids: [], into: parent.id })
                }}
              >
                {m.new_copyInstead()}
              </button>
              <span {...stylex.props(styles.spring)} />
              <Button type="submit" disabled={!ready || make.isPending}>
                {names.length > 1 ? m.new_makeMany({ count: names.length }) : m.new_make()}
              </Button>
            </div>
          </form>
        )}
      </PopoverContent>
    </Popover>
  )
}
