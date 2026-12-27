import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { GripVerticalIcon, MonitorIcon, MoonIcon, SmartphoneIcon, SunIcon } from 'lucide-react'
import { MAX_PRIMARY_LOGIN_METHODS } from '@qualy/auth-contract/login-icons'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioBody, FolioPart, FolioSplit } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { MoreMenu } from '@qualy/ui/more-menu'
import { Bone, waveAt, Words } from '@qualy/ui/outline'
import { Tag } from '@qualy/ui/screen'
import { Switch } from '@qualy/ui/switch'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useReorder } from '@qualy/ui/use-reorder'
import { useList } from '@qualy/web-i18n'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { authApi } from '../../api.ts'
import { useIdentity } from '../../identity.ts'
import { LoginMethodGlyph } from '../../sign-in/glyph.tsx'
import { type Arrangement, type Door, groupsOf, type UserTypeRow, wholeOf } from './doors.ts'
import { doorRefusalWords } from './refusal-words.ts'
import { SignInPreview } from './SignInPreview.tsx'
import * as m from '#messages'

// The sign-in page put in order: the doors it lists in full, the ones it shows
// as pictures under them, and beside both how that looks. A door is dragged to
// its place, or moved there by the arrow keys from its handle; in the hand,
// from its menu.

/** the line between the two groups, which a door passes to be in the other */
const LINE = 'line'

const styles = stylex.create({
  rows: { display: 'flex', flexDirection: 'column', gap: 8 },
  row: {
    display: 'grid',
    gridTemplateColumns: '16px 20px minmax(0, 1fr) auto',
    boxSizing: 'border-box',
    minHeight: 58,
    alignItems: 'center',
    columnGap: 11,
    paddingBlock: 8,
    paddingInline: '10px 12px',
    borderRadius: 10,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  bare: { gridTemplateColumns: '20px minmax(0, 1fr) auto', paddingInlineStart: 14 },
  lifted: { opacity: 0.4 },
  before: { boxShadow: `inset 0 0 0 1px ${tokens.border}, 0 -5px 0 -3px ${tokens.foreground}` },
  after: { boxShadow: `inset 0 0 0 1px ${tokens.border}, 0 5px 0 -3px ${tokens.foreground}` },
  grip: {
    display: 'grid',
    width: 22,
    height: 34,
    placeItems: 'center',
    marginInlineStart: -5,
    padding: 0,
    borderWidth: 0,
    borderRadius: 6,
    color: tokens.mutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'grab', ':active': 'grabbing' },
    touchAction: 'none',
  },
  glyph: { width: 15, height: 15 },
  name: { fontWeight: 600, textAlign: 'start' },
  under: {
    display: 'block',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  due: { color: tokens.warningForeground },
  best: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    cursor: 'pointer',
  },
  end: { display: 'flex', alignItems: 'center', gap: 4 },
  spot: {
    display: 'grid',
    minHeight: 56,
    placeItems: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: tokens.border,
    borderRadius: 10,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  spotOver: { borderColor: tokens.foreground, color: tokens.foreground },
  // the picture stands beside the order, and under it where there is no room
  stage: {
    boxSizing: 'border-box',
    flexShrink: 0,
    // a picture is as large as there is room for, and the order keeps its own
    width: { default: '44%', [breakpoints.phone]: 'auto' },
    minWidth: { default: 300, [breakpoints.phone]: 0 },
    maxWidth: { default: 460, [breakpoints.phone]: 'none' },
    padding: { default: '20px 24px', [breakpoints.phone]: `20px ${layout.pageGutter} 32px` },
    borderInlineStartWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    borderBlockStartWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
  },
  stageHead: {
    display: 'flex',
    minHeight: 32,
    alignItems: 'center',
    gap: 6,
    marginBlockEnd: 14,
  },
  stageName: { margin: 0, marginInlineEnd: 'auto', fontSize: 14, fontWeight: 600 },
  look: {
    display: 'grid',
    width: 32,
    height: 32,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 8,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  lookOn: { color: tokens.foreground, backgroundColor: tokens.surfaceMuted },
  lookGlyph: { width: 16, height: 16 },
  rule: { width: 1, height: 16, marginInline: 4, backgroundColor: tokens.border },
})

function Look({
  icon: Icon,
  name,
  on,
  onPick,
}: {
  icon: typeof SunIcon
  name: string
  on: boolean
  onPick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      aria-pressed={on}
      onClick={onPick}
      {...stylex.props(styles.look, on && styles.lookOn)}
    >
      <Icon aria-hidden {...stylex.props(styles.lookGlyph)} />
    </button>
  )
}

export function ArrangeSheet({
  doors,
  types,
  canManage,
  refresh,
  onOpen,
}: {
  doors: readonly Door[]
  types: readonly UserTypeRow[]
  canManage: boolean
  refresh: () => Promise<unknown>
  onOpen: (doorId: string) => void
}) {
  const api = useApi(authApi)
  const listed = useList()
  const tenant = useIdentity().data?.user?.tenant.name ?? null
  const [hand, setHand] = useState(false)
  const [dark, setDark] = useState(false)
  // where a door was just put, until the server has said it as well
  const [moved, setMoved] = useState<Arrangement | null>(null)
  const groups = groupsOf(doors)
  const byId = new Map(doors.map((door) => [door.id, door]))
  const now: Arrangement = moved ?? {
    primary: groups.primary.map(({ id }) => id),
    secondary: groups.secondary.map(({ id }) => id),
  }
  const flat = [...now.primary, LINE, ...now.secondary]
  const line = now.primary.length
  const arrange = useApiMutation({
    mutationFn: (next: Arrangement) =>
      api.identity.setAuthProviderOrder({ payload: wholeOf(doors, next) }),
    onError: (error) => {
      toast.error(doorRefusalWords(error))
    },
    onSettled: async () => {
      await refresh()
      setMoved(null)
    },
  })
  const recommend = useApiMutation({
    mutationFn: (providerId: string | null) =>
      api.identity.setRecommendedAuthProvider({ payload: { providerId } }),
    onError: (error) => {
      toast.error(doorRefusalWords(error))
    },
    onSettled: refresh,
  })
  const move = (from: number, to: number) => {
    const next = [...flat]
    const [door] = next.splice(from, 1)
    next.splice(to, 0, door!)
    const at = next.indexOf(LINE)
    if (at > MAX_PRIMARY_LOGIN_METHODS) {
      toast.error(m.doors_primaryFull({ most: MAX_PRIMARY_LOGIN_METHODS }))
      return
    }
    const arranged = { primary: next.slice(0, at), secondary: next.slice(at + 1) }
    setMoved(arranged)
    arrange.mutate(arranged)
  }
  const order = useReorder(flat.length, move)
  const audience = (door: Door) => {
    const { audience: who } = door
    if (who.mode === 'unrestricted') return m.doors_forAll()
    const names = types.filter((type) => who.userTypeIds.includes(type.id))
    return names.length === 0 ? (
      <span {...stylex.props(styles.due)}>{m.doors_forNobody()}</span>
    ) : (
      listed(names.map(({ name }) => name))
    )
  }
  const named = (door: Door, under: React.ReactNode) => (
    <span>
      <button
        type="button"
        onClick={() => onOpen(door.id)}
        {...stylex.props(linkStyles.link, styles.name)}
      >
        {door.name}
      </button>
      <span {...stylex.props(styles.under)}>{under}</span>
    </span>
  )
  const row = (index: number) => {
    const door = byId.get(flat[index]!)
    if (door === undefined) return null
    const first = index < line
    const glyph = <LoginMethodGlyph code={door.code} name={door.name} icon={door.icon} />
    const best = !first ? null : canManage ? (
      <label {...stylex.props(styles.best)}>
        {m.doors_recommended()}
        <Switch
          checked={door.recommended}
          disabled={recommend.isPending}
          aria-label={m.doors_recommend({ name: door.name })}
          onCheckedChange={(on) => recommend.mutate(on ? door.id : null)}
        />
      </label>
    ) : (
      door.recommended && <Tag>{m.doors_recommended()}</Tag>
    )
    const marks = {
      'data-testid': 'door-row',
      'data-code': door.code,
      'data-group': first ? 'primary' : 'secondary',
    }
    if (!canManage) {
      return (
        <div key={door.id} {...marks} {...stylex.props(styles.row, styles.bare)}>
          {glyph}
          {named(door, audience(door))}
          {best}
        </div>
      )
    }
    return (
      <div key={door.id}>
        <AtWidth from={768}>
          <div
            {...marks}
            {...order.row(index)}
            {...stylex.props(
              styles.row,
              order.lifted(index) && styles.lifted,
              order.edge(index) === 'before' && styles.before,
              order.edge(index) === 'after' && styles.after,
            )}
          >
            <button
              type="button"
              aria-label={m.doors_move({ name: door.name })}
              title={m.doors_moveHint()}
              {...order.handle(index)}
              {...stylex.props(styles.grip)}
            >
              <GripVerticalIcon aria-hidden {...stylex.props(styles.glyph)} />
            </button>
            {glyph}
            {named(door, audience(door))}
            {best}
          </div>
        </AtWidth>
        <AtWidth below={768}>
          <div {...marks} {...stylex.props(styles.row, styles.bare)}>
            {glyph}
            {named(door, audience(door))}
            <span {...stylex.props(styles.end)}>
              {best}
              <MoreMenu
                label={m.doors_more({ name: door.name })}
                groups={[
                  [
                    index !== 0 &&
                      index !== line + 1 && {
                        name: m.doors_up(),
                        onAct: () => move(index, index - 1),
                      },
                    index !== line - 1 &&
                      index !== flat.length - 1 && {
                        name: m.doors_down(),
                        onAct: () => move(index, index + 1),
                      },
                  ],
                  [
                    first
                      ? { name: m.doors_toSecondary(), onAct: () => move(index, flat.length - 1) }
                      : {
                          name: m.doors_toPrimary(),
                          disabled: line >= MAX_PRIMARY_LOGIN_METHODS,
                          onAct: () => move(index, line),
                        },
                  ],
                ]}
              />
            </span>
          </div>
        </AtWidth>
      </div>
    )
  }
  const spot = (name: string, target: number) => (
    <div
      {...order.spot(name, target)}
      data-testid={`doors-spot-${name}`}
      {...stylex.props(styles.spot, order.over(name) && styles.spotOver)}
    >
      {m.doors_dropHere()}
    </div>
  )
  const empty = <span {...stylex.props(styles.under)}>{m.doors_none()}</span>
  const shown = [
    ...now.primary.map((id) => ({ ...byId.get(id)!, prominence: 'primary' as const })),
    ...now.secondary.map((id) => ({ ...byId.get(id)!, prominence: 'secondary' as const })),
  ]
  return (
    <FolioSplit>
      <FolioBody data-testid="doors-arranged">
        <FolioPart
          name={m.doors_primary()}
          note={m.doors_primaryNote({ most: MAX_PRIMARY_LOGIN_METHODS, count: line })}
        >
          <div {...stylex.props(styles.rows)}>
            {now.primary.map((_, index) => row(index))}
            {line === 0 && !canManage && empty}
            {canManage && line === 0 && spot('primary', line)}
          </div>
        </FolioPart>
        <FolioPart ruled name={m.doors_secondary()} note={m.doors_secondaryNote()}>
          <div {...stylex.props(styles.rows)}>
            {now.secondary.map((_, index) => row(line + 1 + index))}
            {now.secondary.length === 0 && !canManage && empty}
            {canManage && now.secondary.length === 0 && spot('secondary', flat.length)}
          </div>
        </FolioPart>
        {groups.resting.length > 0 && (
          <FolioPart ruled last name={m.doors_resting()}>
            <div {...stylex.props(styles.rows)}>
              {groups.resting.map((door) => (
                <div
                  key={door.id}
                  data-testid="door-resting"
                  {...stylex.props(styles.row, styles.bare)}
                >
                  <LoginMethodGlyph code={door.code} name={door.name} icon={door.icon} />
                  {named(
                    door,
                    door.setup === 'complete' ? m.state_disabled() : m.doors_unfinished(),
                  )}
                </div>
              ))}
            </div>
          </FolioPart>
        )}
      </FolioBody>
      <aside aria-label={m.doors_preview()} {...stylex.props(styles.stage)}>
        <div {...stylex.props(styles.stageHead)}>
          <h3 {...stylex.props(styles.stageName)}>{m.doors_preview()}</h3>
          <Look icon={MonitorIcon} name={m.doors_desk()} on={!hand} onPick={() => setHand(false)} />
          <Look
            icon={SmartphoneIcon}
            name={m.doors_hand()}
            on={hand}
            onPick={() => setHand(true)}
          />
          <span aria-hidden {...stylex.props(styles.rule)} />
          <Look icon={SunIcon} name={m.doors_light()} on={!dark} onPick={() => setDark(false)} />
          <Look icon={MoonIcon} name={m.doors_dark()} on={dark} onPick={() => setDark(true)} />
        </div>
        <SignInPreview tenant={tenant} doors={shown} hand={hand} dark={dark} />
      </aside>
    </FolioSplit>
  )
}

/** the same before the ways in are here: its parts by name, and a row to each */
export function ArrangeWaits() {
  const tenant = useIdentity().data?.user?.tenant.name ?? null
  const rows = (many: number) => (
    <div {...stylex.props(styles.rows)}>
      {Array.from({ length: many }, (_, at) => (
        <div key={at} {...stylex.props(styles.row, styles.bare, waveAt(at))}>
          <Bone w={20} h={20} />
          <span>
            <Words w={[72, 58][at % 2]!} h={11} />
            <Words w={[112, 148][at % 2]!} h={9} xstyle={styles.under} />
          </span>
          <Bone w={34} h={18} />
        </div>
      ))}
    </div>
  )
  return (
    <FolioSplit>
      <FolioBody>
        <FolioPart name={m.doors_primary()}>{rows(2)}</FolioPart>
        <FolioPart ruled last name={m.doors_secondary()} note={m.doors_secondaryNote()}>
          {rows(1)}
        </FolioPart>
      </FolioBody>
      <aside aria-label={m.doors_preview()} {...stylex.props(styles.stage)}>
        <div {...stylex.props(styles.stageHead)}>
          <h3 {...stylex.props(styles.stageName)}>{m.doors_preview()}</h3>
        </div>
        <SignInPreview tenant={tenant} doors={[]} hand={false} dark={false} />
      </aside>
    </FolioSplit>
  )
}
