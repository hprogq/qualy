import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { Field } from '@qualy/ui/admin'
import { Checkbox } from '@qualy/ui/checkbox'
import { Input } from '@qualy/ui/input'
import { Segmented } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { useList } from '@qualy/web-i18n'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { UnitField } from '@qualy/web-table/unit-field'
import { orgApi } from '../api.ts'
import { refusalWords } from '../refusal-words.ts'
import { type OrgNode, type OrgShape, parentTypesOf, withinOf } from '../shape.ts'
import { namesRepeated, yearIn } from './spread-names.ts'
import { pickedUnits } from './units-of.ts'
import * as m from '#messages'

// A part of the structure made again beside itself or elsewhere: the way a new
// year is set up. What to copy, where to and what to put in place of the year
// on one side; every unit that will be made on the other, to leave some out.

const styles = stylex.create({
  half: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
  },
  head: {
    display: 'flex',
    flexShrink: 0,
    height: 48,
    alignItems: 'center',
    gap: 10,
    paddingInline: 22,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontWeight: 600,
  },
  quiet: { fontWeight: 400, fontSize: 13, color: tokens.mutedForeground },
  form: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 20,
    paddingBlock: 18,
    paddingInline: 22,
    overflowY: 'auto',
  },
  swap: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
    alignItems: 'center',
    gap: 10,
  },
  arrow: { width: 16, height: 16, color: tokens.mutedForeground },
  made: { minHeight: 0, flexGrow: 1, overflowY: 'auto', paddingBlock: 8, paddingInline: 16 },
  line: {
    display: 'flex',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 10,
    fontSize: 14,
    cursor: 'pointer',
  },
  deep: (depth: number) => ({ paddingInlineStart: 6 + depth * 22 }),
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  strong: { fontWeight: 600 },
  out: { opacity: 0.45 },
  kind: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  wrong: { flexShrink: 0, fontSize: 13, color: tokens.warningForeground },
  none: { margin: 0, padding: 12, fontSize: 14, color: tokens.mutedForeground },
  tabs: { flexShrink: 0, paddingBlock: 12, paddingInline: 16 },
})

/** the server makes no more of them in one go */
const MOST = 2000

export function CopyUnits({
  shape,
  from,
  into,
  open,
  refresh,
  onClose,
  onMade,
}: {
  shape: OrgShape
  /** what is copied to begin with; null where it is still to be chosen */
  from: string | null
  into: string | null
  open: boolean
  refresh: () => Promise<unknown>
  onClose: () => void
  onMade: (id: string) => void
}) {
  const api = useApi(orgApi)
  const listed = useList()
  // the two halves stand one at a time in the hand
  const narrow = useIsBelow(768)
  const [half, setHalf] = useState<'settings' | 'made'>('settings')
  // the last of what stands there is the one a next is most likely made after
  const [sourceId, setSourceId] = useState<string | null>(
    () => from ?? shape.childrenOf.get(into ?? '')?.at(-1)?.id ?? null,
  )
  const source = shape.byId.get(sourceId ?? '')
  const [parentId, setParentId] = useState<string | null>(() => into ?? source?.parentId ?? null)
  const year = source === undefined ? null : yearIn(source.name)
  const [find, setFind] = useState(year?.[0] ?? '')
  const [put, setPut] = useState(year?.[1] ?? '')
  const [out, setOut] = useState<ReadonlySet<string>>(new Set())
  const units = useMemo(() => pickedUnits(shape), [shape])
  const all = useMemo(
    () => (source === undefined ? [] : withinOf(shape, source.id)),
    [shape, source],
  )
  const named = (node: OrgNode) =>
    (find === '' ? node.name : node.name.replaceAll(find, put)).trim()
  const taken = useMemo(() => {
    const left = new Set<string>()
    // a unit goes with the one it stands under
    for (const node of all)
      if (!out.has(node.id) && (node.id === sourceId || left.has(node.parentId ?? '')))
        left.add(node.id)
    return left
  }, [all, out, sourceId])
  const parent = shape.byId.get(parentId ?? '')
  const allowed = new Set(
    source === undefined ? [] : parentTypesOf(shape, source.orgTypeId).map(({ id }) => id),
  )
  const mayStand = (id: string) => {
    const node = shape.byId.get(id)
    return (
      node !== undefined &&
      allowed.has(node.orgTypeId) &&
      (all.length > 1 ? node.subtreeManageable : node.manageable)
    )
  }
  // the names that would stand twice under one unit, by the unit they stand at
  const wrong = useMemo(() => {
    const twice = new Set<string>()
    const under = new Map<string, OrgNode[]>()
    for (const node of all) {
      if (!taken.has(node.id)) continue
      const above = node.id === sourceId ? '' : (node.parentId ?? '')
      under.set(above, [...(under.get(above) ?? []), node])
    }
    for (const [above, siblings] of under) {
      const there =
        above === '' && parentId !== null
          ? new Set((shape.childrenOf.get(parentId) ?? []).map(({ name }) => name))
          : new Set<string>()
      const names = siblings.map(named)
      const repeated = new Set(namesRepeated(names, there))
      siblings.forEach((node, at) => {
        if (repeated.has(names[at]!) || names[at] === '') twice.add(node.id)
      })
    }
    return twice
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, taken, find, put, parentId, shape, sourceId])
  const copy = useApiMutation({
    mutationFn: () =>
      api.org.copyNodes({
        payload: {
          parentId: parentId!,
          units: all
            .filter((node) => taken.has(node.id))
            .map((node) => ({ sourceId: node.id, name: named(node) })),
        },
      }),
    onSuccess: ({ nodes }) => {
      toast.success(m.new_made({ count: taken.size }))
      onClose()
      if (nodes[0] !== undefined) onMade(nodes[0].id)
    },
    onError: (error) => {
      toast.error(refusalWords(error, listed))
    },
    onSettled: refresh,
  })
  const placed = parent !== undefined && mayStand(parent.id)
  const ready =
    source !== undefined && placed && wrong.size === 0 && taken.size > 0 && taken.size <= MOST
  const says =
    source === undefined
      ? m.copy_chooseFrom()
      : !placed
        ? m.copy_chooseInto()
        : wrong.size > 0
          ? m.copy_mendNames({ count: wrong.size })
          : taken.size > MOST
            ? m.new_tooMany({ most: MOST })
            : m.copy_willMake({ name: parent.name, count: taken.size })
  const base = source?.depth ?? 0
  return (
    <WorkWindow
      open={open}
      testId="units-copy"
      width="940px"
      title={m.copy_title()}
      about={<span {...stylex.props(styles.quiet)}>{m.copy_about()}</span>}
      onClose={onClose}
    >
      <WorkBody
        onClose={onClose}
        {...(narrow
          ? {
              tabs: (
                <div {...stylex.props(styles.tabs)}>
                  <Segmented
                    label={m.copy_title()}
                    value={half}
                    onChange={(next) => setHalf(next)}
                    options={[
                      { value: 'settings', label: m.copy_settings() },
                      { value: 'made', label: m.copy_madeCount({ count: taken.size }) },
                    ]}
                  />
                </div>
              ),
            }
          : {})}
        first={
          narrow && half !== 'settings'
            ? null
            : {
                name: m.copy_settings(),
                width: 380,
                body: (
                  <div {...stylex.props(styles.half)}>
                    <div {...stylex.props(styles.head)}>{m.copy_settings()}</div>
                    <div {...stylex.props(styles.form)}>
                      <Field label={m.copy_from()}>
                        {(id) => (
                          <UnitField
                            id={id}
                            label={m.copy_from()}
                            placeholder={m.chooseUnit()}
                            units={units}
                            chosen={sourceId}
                            may={(one) => shape.byId.get(one)?.parentId !== null}
                            near={into === null ? [] : [into]}
                            onChoose={(next) => {
                              setSourceId(next)
                              setOut(new Set())
                              const years = yearIn(shape.byId.get(next)?.name ?? '')
                              setFind(years?.[0] ?? '')
                              setPut(years?.[1] ?? '')
                              if (into === null) setParentId(shape.byId.get(next)?.parentId ?? null)
                            }}
                          />
                        )}
                      </Field>
                      <Field
                        label={m.copy_into()}
                        {...(source === undefined
                          ? {}
                          : {
                              hint: m.move_mayStand({
                                type: shape.typeById.get(source.orgTypeId)?.name ?? '',
                                names: listed(
                                  parentTypesOf(shape, source.orgTypeId).map(({ name }) => name),
                                ),
                              }),
                            })}
                      >
                        {(id) => (
                          <UnitField
                            id={id}
                            label={m.copy_into()}
                            placeholder={m.chooseUnit()}
                            units={units}
                            chosen={parentId}
                            may={mayStand}
                            onChoose={setParentId}
                          />
                        )}
                      </Field>
                      <Field label={m.copy_replace()} hint={m.copy_replaceHint()}>
                        {(id) => (
                          <div {...stylex.props(styles.swap)}>
                            <Input
                              id={id}
                              aria-label={m.copy_find()}
                              placeholder={m.copy_find()}
                              value={find}
                              onChange={(event) => setFind(event.currentTarget.value)}
                            />
                            <ArrowRightIcon aria-hidden {...stylex.props(styles.arrow)} />
                            <Input
                              aria-label={m.copy_put()}
                              placeholder={m.copy_put()}
                              value={put}
                              onChange={(event) => setPut(event.currentTarget.value)}
                            />
                          </div>
                        )}
                      </Field>
                    </div>
                  </div>
                ),
              }
        }
        second={
          narrow && half !== 'made'
            ? null
            : {
                name: m.copy_made(),
                body: (
                  <div {...stylex.props(styles.half)}>
                    <div {...stylex.props(styles.head)}>
                      {m.copy_made()}
                      <span {...stylex.props(styles.quiet)}>
                        {m.types_count({ count: taken.size })}
                      </span>
                    </div>
                    <div {...stylex.props(styles.made)}>
                      {all.length === 0 && (
                        <p {...stylex.props(styles.none)}>{m.copy_chooseFrom()}</p>
                      )}
                      {all.map((node) => {
                        const on = taken.has(node.id)
                        const first = node.id === sourceId
                        return (
                          <label
                            key={node.id}
                            {...stylex.props(styles.line, styles.deep(node.depth - base))}
                          >
                            <Checkbox
                              aria-label={named(node)}
                              checked={on}
                              disabled={first || (!on && !taken.has(node.parentId ?? ''))}
                              onCheckedChange={() =>
                                setOut((now) => {
                                  const next = new Set(now)
                                  if (!next.delete(node.id)) next.add(node.id)
                                  return next
                                })
                              }
                            />
                            <span
                              {...stylex.props(
                                styles.name,
                                (shape.childrenOf.get(node.id) ?? []).length > 0 && styles.strong,
                                !on && styles.out,
                              )}
                            >
                              {named(node)}
                            </span>
                            {on && wrong.has(node.id) ? (
                              <span {...stylex.props(styles.wrong)}>{m.copy_nameTaken()}</span>
                            ) : (
                              <span {...stylex.props(styles.kind)}>
                                {shape.typeById.get(node.orgTypeId)?.name}
                              </span>
                            )}
                          </label>
                        )
                      })}
                    </div>
                  </div>
                ),
              }
        }
        foot={{
          says,
          ready,
          key: m.new_make(),
          disabled: !ready || copy.isPending,
          onAct: () => copy.mutate(),
        }}
      />
    </WorkWindow>
  )
}
