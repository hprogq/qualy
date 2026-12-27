import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { ConfirmDialog, Field } from '@qualy/ui/admin'
import {
  AsidePart,
  FactWaits,
  FolioAside,
  FolioBody,
  FolioNote,
  FolioPart,
  FolioSplit,
  SaveFoot,
} from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { OutlineForm } from '@qualy/ui/outline'
import { Switch } from '@qualy/ui/switch'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useList, useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useSheetDrafts } from '@qualy/web-runtime'
import { TickCards, TickCardsWait } from '@qualy/web-table/tick-cards'
import { authApi } from '../../api.ts'
import { gapped } from '../../sign-in/gapped.ts'
import { CopyLine } from './CopyLine.tsx'
import { DoorAside, UsageWaits } from './DoorAside.tsx'
import type { Activity, Door, DoorDetail, UserTypeRow } from './doors.ts'
import type { EntranceKind } from './form-values.ts'
import { IconChoice } from './IconChoice.tsx'
import { MethodFields } from './MethodFields.tsx'
import { doorRefusalWords } from './refusal-words.ts'
import { useDoorDraft } from './use-door-draft.ts'
import * as m from '#messages'

// One door: whom it takes, what its kind has to know to reach the other side,
// and how it is shown on the sign-in page; beside them how it is used.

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
  quiet: { color: tokens.mutedForeground },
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
  connection: { display: 'flex', flexDirection: 'column', gap: 18 },
})

export function DoorSheet({
  door,
  detail,
  kind,
  types,
  activity,
  canManage,
  canManageTrust,
  refresh,
}: {
  door: Door
  detail: DoorDetail | undefined
  kind: EntranceKind | undefined
  types: readonly UserTypeRow[]
  activity: Activity | undefined | null
  /** its name, whom it takes, how it looks */
  canManage: boolean
  /** what it believes: its settings and secrets */
  canManageTrust: boolean
  refresh: () => Promise<unknown>
}) {
  const api = useApi(authApi)
  const listed = useList()
  const locale = useLocale()
  const draft = useDoorDraft({ door, detail, kind, types, refresh })
  const { count, says, saving, save, drop } = useSheetDrafts(draft.draft)
  const [asking, setAsking] = useState(false)
  const clearSecret = useApiMutation({
    mutationFn: (key: string) =>
      api.identity.deleteAuthProviderSecret({
        params: { providerId: door.id, key },
        query: { version: String(door.version) },
      }),
    onError: (error) => {
      toast.error(doorRefusalWords(error))
    },
    onSettled: refresh,
  })
  const fields = kind?.fields ?? []
  const labelOf = (key: string) => fields.find((field) => field.key === key)?.label ?? key
  const gaps = detail?.missing ?? []
  const missing = gaps.flatMap((gap) => (gap.kind === 'field' ? [labelOf(gap.key)] : []))
  const unreadable = gaps.flatMap((gap) =>
    gap.kind === 'secret-unreadable' ? [labelOf(gap.key)] : [],
  )
  const on = door.status === 'active'
  const cards = types.map((type) => ({
    key: type.id,
    name: type.name,
    on: draft.takes(type.id),
    moved: draft.moved(type.id),
    many: type.userCount,
    why: m.types_people({ count: type.userCount }),
  }))
  const connected = kind !== undefined && fields.length > 0
  return (
    <>
      <FolioSplit>
        <FolioBody data-testid="door-sheet">
          {gaps.some((gap) => gap.kind === 'driver') && (
            <FolioNote due>{m.doors_driverMissing()}</FolioNote>
          )}
          {gaps.some((gap) => gap.kind === 'public-origin') && (
            <FolioNote due>{m.doors_originMissing()}</FolioNote>
          )}
          {missing.length > 0 && (
            <FolioNote due data-testid="door-missing">
              {m.doors_missing({ fields: gapped(listed(missing), locale) })}
            </FolioNote>
          )}
          {unreadable.length > 0 && (
            <FolioNote due data-testid="door-unreadable">
              {m.doors_unreadable({ fields: gapped(listed(unreadable), locale) })}
            </FolioNote>
          )}
          <FolioPart
            name={m.doors_audience()}
            {...(canManage
              ? {
                  tools: (
                    <label {...stylex.props(styles.anywhere)}>
                      {m.doors_anyType()}
                      <Switch
                        aria-label={m.doors_anyType()}
                        checked={draft.open}
                        onCheckedChange={draft.turnOpen}
                      />
                    </label>
                  ),
                }
              : {})}
          >
            {draft.open ? (
              <span {...stylex.props(styles.quiet)}>{m.doors_anyTypeSays()}</span>
            ) : !canManage && cards.every((card) => !card.on) ? (
              <span {...stylex.props(styles.quiet)}>{m.doors_forNobody()}</span>
            ) : (
              <TickCards
                label={m.doors_audience()}
                cards={cards}
                onTurn={canManage ? draft.turn : undefined}
              />
            )}
          </FolioPart>
          {(connected || detail === undefined || detail.callbackUrl !== null) && (
            <FolioPart ruled name={m.doors_connection()}>
              {detail === undefined ? (
                <OutlineForm rows={2} />
              ) : (
                <div {...stylex.props(styles.connection)}>
                  {detail.callbackUrl !== null && (
                    <CopyLine
                      label={m.doors_callback()}
                      hint={m.doors_callbackSays()}
                      value={detail.callbackUrl}
                    />
                  )}
                  {connected && (
                    <MethodFields
                      kind={kind}
                      config={detail.config}
                      secrets={detail.secrets}
                      draft={draft.values}
                      onChange={draft.setValues}
                      disabled={!canManageTrust}
                      {...(canManageTrust
                        ? { onClear: (key: string) => clearSecret.mutate(key) }
                        : {})}
                      // a door in service keeps the secrets it needs
                      clearable={(key) =>
                        !clearSecret.isPending &&
                        !(on && fields.some((field) => field.key === key && field.required))
                      }
                    />
                  )}
                </div>
              )}
            </FolioPart>
          )}
          <FolioPart ruled last name={m.doors_look()}>
            <div {...stylex.props(styles.fields)}>
              <Field label={m.doors_name()} required>
                {(id) => (
                  <Input
                    id={id}
                    value={draft.name}
                    maxLength={100}
                    disabled={!canManage}
                    onChange={(event) => draft.setName(event.currentTarget.value)}
                  />
                )}
              </Field>
              <IconChoice door={door} canManage={canManage} refresh={refresh} />
            </div>
          </FolioPart>
        </FolioBody>
        <DoorAside door={door} detail={detail} activity={activity} />
      </FolioSplit>
      {count > 0 && (
        <SaveFoot
          says={m.unsaved({ count })}
          {...(says[0] === undefined ? {} : { note: says[0] })}
          dropLabel={m.drop()}
          saveLabel={m.save()}
          saving={saving}
          disabled={draft.blocked}
          onDrop={drop}
          onSave={() => (draft.ending > 0 ? setAsking(true) : void save())}
        />
      )}
      <ConfirmDialog
        open={asking}
        title={m.doors_endingTitle({ count: draft.ending })}
        description={m.types_signOutSays()}
        confirmLabel={m.save()}
        cancelLabel={commonMessages.action_cancel()}
        pending={saving}
        onCancel={() => setAsking(false)}
        onConfirm={() => void save().then(() => setAsking(false))}
      />
    </>
  )
}

/** one door before anybody knows which it is */
export function DoorWaits() {
  return (
    <FolioSplit>
      <FolioBody>
        <FolioPart name={m.doors_audience()}>
          <TickCardsWait cards={5} />
        </FolioPart>
        <FolioPart ruled name={m.doors_connection()}>
          <OutlineForm rows={2} />
        </FolioPart>
      </FolioBody>
      <FolioAside label={m.doors_usage()}>
        <AsidePart first name={m.doors_lately()}>
          <UsageWaits />
        </AsidePart>
        <AsidePart name={m.doors_standing()}>
          <FactWaits names={[m.doors_sessions(), m.doors_code(), m.types_createdAt()]} />
        </AsidePart>
      </FolioAside>
    </FolioSplit>
  )
}
