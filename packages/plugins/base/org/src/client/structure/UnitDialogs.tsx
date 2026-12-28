import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { NamespacedId } from '@qualy/ui-contract'
import { ConfirmDialog, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioLines, LineOf } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { linkStyles } from '@qualy/ui/link-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { PageLink, useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { TickCards } from '@qualy/web-table/tick-cards'
import { UnitPick } from '@qualy/web-table/unit-pick'
import { orgApi } from '../api.ts'
import { refusalWords } from '../refusal-words.ts'
import {
  aboveOf,
  childTypesOf,
  type OrgNode,
  type OrgShape,
  parentTypesOf,
  withinOf,
} from '../shape.ts'
import type { UnitAct } from './acts.ts'
import { CopyUnits } from './CopyUnits.tsx'
import { pickedUnits } from './units-of.ts'
import * as m from '#messages'

// The window for whatever is asked for with some units: another name, another
// place, another kind, a copy, or their removal. Each says first what it comes
// to, and what stands in its way.

const styles = stylex.create({
  says: { flexGrow: 1 },
  effects: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: 18,
    rowGap: 12,
    margin: 0,
    paddingBlockStart: 14,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 14,
    lineHeight: '21px',
  },
  effect: { color: tokens.mutedForeground },
  lines: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 6, margin: 0 },
  names: { display: 'block', fontSize: 13, color: tokens.mutedForeground },
  unit: { fontWeight: 600 },
})

interface Asked {
  readonly shape: OrgShape
  readonly refresh: () => Promise<unknown>
  readonly onClose: () => void
}

const useSaid = () => {
  const listed = useList()
  return (error: Parameters<typeof refusalWords>[0]) => {
    toast.error(refusalWords(error, listed))
  }
}

function Rename({ of, open, refresh, onClose }: Asked & { of: OrgNode; open: boolean }) {
  const api = useApi(orgApi)
  const say = useSaid()
  const [name, setName] = useState(of.name)
  const [taken, setTaken] = useState<string | null>(null)
  const words = name.trim()
  const rename = useApiMutation({
    mutationFn: () => api.org.renameNode({ params: { nodeId: of.id }, payload: { name: words } }),
    onSuccess: () => {
      toast.success(m.renamed())
      onClose()
    },
    onError: (error) => {
      if (error._tag === 'ORG_NODE_CONFLICT') setTaken(words)
      else say(error)
    },
    onSettled: refresh,
  })
  const ready = words !== '' && words !== of.name && !rename.isPending
  return (
    <FormDialog
      open={open}
      title={m.act_rename()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button disabled={!ready} onClick={() => rename.mutate()}>
            {m.save()}
          </Button>
        </>
      }
    >
      <Field
        required
        label={m.unitName()}
        {...(taken !== null && taken === words ? { error: m.error_nodeConflict() } : {})}
      >
        {(id) => (
          <Input
            id={id}
            value={name}
            maxLength={255}
            onChange={(event) => setName(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && ready) rename.mutate()
            }}
          />
        )}
      </Field>
    </FormDialog>
  )
}

function Move({
  shape,
  nodes,
  open,
  refresh,
  onClose,
  onDone,
}: Asked & { nodes: readonly OrgNode[]; open: boolean; onDone: () => void }) {
  const api = useApi(orgApi)
  const query = useApiQuery(orgApi)
  const listed = useList()
  const say = useSaid()
  const [to, setTo] = useState<string | null>(null)
  const units = useMemo(() => pickedUnits(shape), [shape])
  const types = [...new Set(nodes.map((node) => node.orgTypeId))]
  // under which every one of them may stand
  const allowed = shape.types.filter((type) =>
    types.every((one) => parentTypesOf(shape, one).some(({ id }) => id === type.id)),
  )
  const moved = new Set(nodes.flatMap((node) => withinOf(shape, node.id).map(({ id }) => id)))
  const same = nodes.every((node) => node.parentId === nodes[0]!.parentId)
  const barred = (id: string): string | undefined => {
    const node = shape.byId.get(id)
    if (node === undefined) return undefined
    if (moved.has(id)) return m.move_barredInside()
    if (same && id === nodes[0]!.parentId) return m.move_barredHere()
    if (!allowed.some((type) => type.id === node.orgTypeId)) return m.move_barredType()
    return node.manageable ? undefined : m.move_barredReach()
  }
  const payload = { nodeIds: nodes.map(({ id }) => id), parentId: to ?? '' }
  const effects = useQuery({
    ...query.org.previewMove.queryOptions({ payload }),
    enabled: open && to !== null,
    placeholderData: (before) => (to === null ? undefined : before),
  })
  const move = useApiMutation({
    mutationFn: () => api.org.setNodePlacements({ payload }),
    onSuccess: () => {
      toast.success(m.move_done({ count: nodes.length }))
      onDone()
    },
    onError: say,
    onSettled: refresh,
  })
  const where = (node: OrgNode) =>
    aboveOf(shape, node.id)
      .map(({ name }) => name)
      .join(' / ')
  return (
    <FormDialog
      open={open}
      size="medium"
      title={
        nodes.length === 1
          ? m.move_titleOne({ name: nodes[0]!.name })
          : m.move_title({ count: nodes.length })
      }
      {...(same ? { description: m.move_from({ path: where(nodes[0]!) }) } : {})}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button disabled={to === null || move.isPending} onClick={() => move.mutate()}>
            {m.act_move()}
          </Button>
        </>
      }
    >
      <Field
        label={m.move_to()}
        hint={
          allowed.length === 0
            ? m.move_nowhere()
            : types.length === 1
              ? m.move_mayStand({
                  type: shape.typeById.get(types[0]!)?.name ?? '',
                  names: listed(allowed.map(({ name }) => name)),
                })
              : m.move_mayAllStand({ names: listed(allowed.map(({ name }) => name)) })
        }
      >
        {() => (
          <UnitPick
            label={m.move_to()}
            units={units}
            chosen={to}
            height={260}
            may={(id) => barred(id) === undefined}
            why={barred}
            near={nodes.flatMap(({ parentId }) => parentId ?? []).slice(0, 1)}
            onChoose={setTo}
          />
        )}
      </Field>
      {to !== null && effects.data !== undefined && effects.data.effects.length > 0 && (
        <dl data-testid="move-effects" {...stylex.props(styles.effects)}>
          {effects.data.effects.map((effect) => (
            <div key={effect.kind} {...stylex.props(effectStyles.line)}>
              <dt {...stylex.props(styles.effect)}>{effect.label}</dt>
              <dd {...stylex.props(styles.lines)}>
                {effect.lines.map((line) => (
                  <span key={line.said}>
                    {line.said}
                    {line.names.length > 0 && (
                      <span {...stylex.props(styles.names)}>{listed(line.names)}</span>
                    )}
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </FormDialog>
  )
}

const effectStyles = stylex.create({ line: { display: 'contents' } })

function Retype({
  shape,
  nodes,
  open,
  refresh,
  onClose,
  onDone,
}: Asked & { nodes: readonly OrgNode[]; open: boolean; onDone: () => void }) {
  const api = useApi(orgApi)
  const say = useSaid()
  const [typeId, setTypeId] = useState<string | null>(null)
  const change = useApiMutation({
    mutationFn: () =>
      api.org.setNodeTypes({
        payload: { nodeIds: nodes.map(({ id }) => id), orgTypeId: typeId! },
      }),
    onSuccess: () => {
      toast.success(m.retype_done({ count: nodes.length }))
      onDone()
    },
    onError: say,
    onSettled: refresh,
  })
  /** why a kind does not fit where they stand; nothing where it does */
  const barred = (type: string): string | undefined => {
    if (nodes.every((node) => node.orgTypeId === type)) return m.retype_barredSame()
    for (const node of nodes) {
      const parent = shape.byId.get(node.parentId ?? '')
      if (
        parent !== undefined &&
        !childTypesOf(shape, parent.orgTypeId).some(({ id }) => id === type)
      )
        return m.retype_barredParent({ name: parent.name })
      const children = childTypesOf(shape, type)
      const kept = (shape.childrenOf.get(node.id) ?? []).find(
        (child) => !children.some(({ id }) => id === child.orgTypeId),
      )
      if (kept !== undefined) return m.retype_barredChild({ name: kept.name })
    }
    return undefined
  }
  return (
    <FormDialog
      open={open}
      restfulFocus
      title={
        nodes.length === 1
          ? m.retype_titleOne({ name: nodes[0]!.name })
          : m.retype_title({ count: nodes.length })
      }
      description={m.retype_says()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button disabled={typeId === null || change.isPending} onClick={() => change.mutate()}>
            {m.save()}
          </Button>
        </>
      }
    >
      <TickCards
        one
        label={m.type()}
        cards={shape.types.map((type) => ({
          key: type.id,
          name: type.name,
          // the one they are of now is told apart until another is chosen
          on:
            type.id === typeId ||
            (typeId === null && nodes.every((node) => node.orgTypeId === type.id)),
          disabled: barred(type.id) !== undefined,
          why: barred(type.id),
        }))}
        onTurn={(id) => setTypeId(id === typeId ? null : id)}
      />
    </FormDialog>
  )
}

/** the server is asked about no more of them at once */
const MOST_CHECKED = 200

function Remove({
  shape,
  nodes: first,
  open,
  refresh,
  onClose,
  onDone,
}: Asked & { nodes: readonly OrgNode[]; open: boolean; onDone: () => void }) {
  const api = useApi(orgApi)
  const query = useApiQuery(orgApi)
  const say = useSaid()
  const [whole, setWhole] = useState(false)
  const all = useMemo(
    () => [
      ...new Map(
        first.flatMap((node) => withinOf(shape, node.id)).map((node) => [node.id, node]),
      ).values(),
    ],
    [first, shape],
  )
  const nodes = whole ? all : first
  // asked anew each time: what stood in the way may have been dealt with
  const check = useQuery({
    ...query.org.checkDeletion.queryOptions({
      payload: { nodeIds: nodes.map(({ id }) => id) },
    }),
    enabled: open,
    staleTime: 0,
  })
  const remove = useApiMutation({
    mutationFn: () => api.org.deleteNodes({ payload: { nodeIds: nodes.map(({ id }) => id) } }),
    onSuccess: () => {
      toast.success(m.delete_done({ count: nodes.length }))
      onDone()
    },
    onError: (error) => {
      say(error)
      onClose()
    },
    onSettled: refresh,
  })
  const known = check.data !== undefined && !check.isFetching
  const held = (check.data?.units ?? []).flatMap((unit) => {
    const usage = unit.usage.filter((one) => one.clearable)
    return unit.children + usage.length === 0 ? [] : [{ ...unit, usage }]
  })
  const several = first.length > 1 || whole
  const title = {
    one: { name: first[0]!.name },
    many: { count: nodes.length },
  }
  if (known && held.length === 0) {
    return (
      <ConfirmDialog
        open={open}
        tone="destructive"
        title={several ? m.delete_title(title.many) : m.delete_titleOne(title.one)}
        description={m.delete_says()}
        confirmLabel={m.remove()}
        cancelLabel={commonMessages.action_cancel()}
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={onClose}
      />
    )
  }
  const children = held.reduce((sum, unit) => sum + unit.children, 0)
  return (
    <FormDialog
      open={open}
      waits={check.data === undefined && !check.isError}
      title={
        several ? m.delete_heldTitle({ count: nodes.length }) : m.delete_heldTitleOne(title.one)
      }
      description={m.heldSays()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_close()}
          </Button>
          <Button disabled={check.isFetching} onClick={() => void check.refetch()}>
            {m.checkAgain()}
          </Button>
        </>
      }
    >
      <FolioLines data-testid="units-held">
        {children > 0 && (
          <LineOf>
            <span {...stylex.props(styles.says)}>{m.delete_heldChildren({ count: children })}</span>
            {!whole && all.length <= MOST_CHECKED && (
              <button
                type="button"
                onClick={() => setWhole(true)}
                {...stylex.props(linkStyles.link)}
              >
                {m.delete_together()}
              </button>
            )}
          </LineOf>
        )}
        {held.flatMap((unit) =>
          unit.usage.map((one) => (
            <LineOf key={`${unit.id} ${one.kind}`}>
              <span {...stylex.props(styles.says)}>
                {several && <span {...stylex.props(styles.unit)}>{unit.name} </span>}
                {m.delete_heldLine({ label: one.label, count: one.count })}
              </span>
              {one.target !== null && (
                <PageLink
                  page={one.target.pageId as NamespacedId}
                  params={one.target.params}
                  search={one.target.search}
                  unavailable={null}
                  className={stylex.props(linkStyles.link).className}
                >
                  {m.see()}
                </PageLink>
              )}
            </LineOf>
          )),
        )}
      </FolioLines>
    </FormDialog>
  )
}

/** whatever is asked for, and nothing while nothing is */
export function UnitDialogs({
  shape,
  act,
  refresh,
  onClose,
  onDone,
  onOpen,
}: {
  shape: OrgShape
  act: UnitAct | null
  refresh: () => Promise<unknown>
  onClose: () => void
  /** some units are somewhere else, or something else, or gone */
  onDone: (act: UnitAct) => void
  onOpen: (id: string) => void
}) {
  // the window stays as it was while it goes away
  const [shown, setShown] = useState<UnitAct | null>(null)
  if (act !== null && act !== shown) setShown(act)
  if (shown === null) return null
  const open = act !== null
  const nodes = shown.ids.flatMap((id) => shape.byId.get(id) ?? [])
  const key = `${shown.kind} ${shown.ids.join(' ')}`
  const asked = { shape, refresh, onClose }
  const done = () => {
    onDone(shown)
    onClose()
  }
  if (shown.kind === 'copy') {
    return (
      <CopyUnits
        key={`${key} ${shown.into ?? ''}`}
        {...asked}
        open={open}
        from={shown.ids[0] ?? null}
        into={shown.into}
        onMade={onOpen}
      />
    )
  }
  if (nodes.length === 0) return null
  switch (shown.kind) {
    case 'rename':
      return <Rename key={key} {...asked} of={nodes[0]!} open={open} />
    case 'move':
      return <Move key={key} {...asked} nodes={nodes} open={open} onDone={done} />
    case 'retype':
      return <Retype key={key} {...asked} nodes={nodes} open={open} onDone={done} />
    case 'delete':
      return <Remove key={key} {...asked} nodes={nodes} open={open} onDone={done} />
  }
}
