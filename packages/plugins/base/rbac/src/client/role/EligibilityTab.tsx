import * as stylex from '@stylexjs/stylex'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { CardFoot, Spacer, Tick, TickGrid, UnsavedMark } from '@qualy/ui/screen'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import * as m from '#messages'
import { ModeCards } from '../ModeCards.tsx'
import type { RoleOptions, RoleRow, TabRead } from './model.ts'
import type { RoleDraft } from './use-role-draft.ts'

const styles = stylex.create({
  part: {
    display: 'flex',
    flexDirection: 'column',
    borderBottomWidth: { default: 1, ':last-of-type': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  partBody: { paddingInline: 16, paddingTop: 10, paddingBottom: 6 },
  partHead: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    paddingInline: 16,
    paddingTop: 12,
    flexWrap: 'wrap',
  },
  partTitle: { fontSize: 13, fontWeight: 600 },
})

/** who may hold the role, and where */
export function EligibilityTab({
  role,
  draft,
  editable,
  options,
  saving,
  onSave,
}: {
  role: RoleRow
  draft: RoleDraft
  editable: boolean
  options: TabRead<RoleOptions>
  saving: boolean
  onSave: () => void
}) {
  const describe = useLoadFailure()
  const { holderMode, setHolderMode, anchorMode, setAnchorMode } = draft
  const { userTypeIds, setUserTypeIds, orgTypeIds, setOrgTypeIds } = draft
  return (
    <AsyncSection
      pending={options.isPending}
      error={options.isError ? describe.of(options.error) : null}
      retrying={options.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void options.refetch()}
    >
      {/* the mode first, and the list only when it is the mode: an
                empty allow-list means nobody, which is a different rule from
                anybody */}
      <div {...stylex.props(styles.part)}>
        <div {...stylex.props(styles.partHead)}>
          <span {...stylex.props(styles.partTitle)}>{m.field_allowedUserTypes()}</span>
        </div>
        <div {...stylex.props(styles.partBody)}>
          <ModeCards
            label={m.field_allowedUserTypes()}
            value={holderMode}
            disabled={!editable}
            onChange={setHolderMode}
            options={[
              {
                value: 'unrestricted',
                title: m.roles_eligibilityAnyone(),
                body: m.field_eligibilityAnyoneBody(),
              },
              {
                value: 'allow-list',
                title: m.roles_eligibilityListed(),
                body: m.field_eligibilityListedBody(),
              },
            ]}
          />
        </div>
        {holderMode === 'allow-list' ? (
          <TickGrid columns={3} label={m.field_allowedUserTypes()}>
            {(options.data?.userTypes ?? []).map((type) => (
              <Tick
                key={type.id}
                label={type.name}
                checked={userTypeIds.includes(type.id)}
                disabled={!editable}
                onChange={(next) =>
                  setUserTypeIds(
                    next ? [...userTypeIds, type.id] : userTypeIds.filter((id) => id !== type.id),
                  )
                }
              />
            ))}
          </TickGrid>
        ) : null}
      </div>

      {role.kind === 'org' && (
        <div {...stylex.props(styles.part)}>
          <div {...stylex.props(styles.partHead)}>
            <span {...stylex.props(styles.partTitle)}>{m.field_allowedOrgTypes()}</span>
          </div>
          <div {...stylex.props(styles.partBody)}>
            <ModeCards
              label={m.field_allowedOrgTypes()}
              value={anchorMode}
              disabled={!editable}
              onChange={setAnchorMode}
              options={[
                {
                  value: 'unrestricted',
                  title: m.roles_anchorAnywhere(),
                  body: m.field_anchorAnywhereBody(),
                },
                {
                  value: 'allow-list',
                  title: m.roles_anchorListed(),
                  body: m.field_anchorListedBody(),
                },
              ]}
            />
          </div>
          {anchorMode === 'allow-list' ? (
            <TickGrid columns={3} label={m.field_allowedOrgTypes()}>
              {(options.data?.orgTypes ?? []).map((type) => (
                <Tick
                  key={type.id}
                  label={type.name}
                  checked={orgTypeIds.includes(type.id)}
                  disabled={!editable}
                  onChange={(next) =>
                    setOrgTypeIds(
                      next ? [...orgTypeIds, type.id] : orgTypeIds.filter((id) => id !== type.id),
                    )
                  }
                />
              ))}
            </TickGrid>
          ) : null}
        </div>
      )}

      {editable && (
        <CardFoot inset>
          {draft.dirty.eligibility && <UnsavedMark>{m.state_unsaved()}</UnsavedMark>}
          <Spacer />
          <Button
            variant="ghost"
            size="sm"
            disabled={!draft.dirty.eligibility}
            onClick={() => draft.discard('eligibility')}
          >
            {m.action_discard()}
          </Button>
          <Button size="sm" disabled={!draft.dirty.eligibility || saving} onClick={onSave}>
            {m.action_save()}
          </Button>
        </CardFoot>
      )}
    </AsyncSection>
  )
}
