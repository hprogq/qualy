import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { FolioTabs } from '@qualy/ui/folio'
import { Segmented } from '@qualy/ui/screen'
import { Tabs } from '@qualy/ui/tabs'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { directoryApi } from '../api.ts'
import { CheckHalf } from './CheckHalf.tsx'
import { FileHalf } from './FileHalf.tsx'
import { FileStep } from './FileStep.tsx'
import { NAME, NUMBER, type Options } from './model.ts'
import { SettingsHalf } from './SettingsHalf.tsx'
import { useImport } from './use-import.ts'
import * as m from '#messages'

// Bringing people in from a file: what is said of the file on the left; on the
// right the file itself, and what bringing it in comes to.

const styles = stylex.create({
  half: {
    display: 'flex',
    boxSizing: 'border-box',
    flexShrink: 0,
    minHeight: 48,
    alignItems: 'center',
    paddingInline: 22,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  name: { margin: 0, fontSize: 14, fontWeight: 600 },
  tabs: {
    display: 'flex',
    flexShrink: 0,
    minHeight: 46,
    alignItems: 'center',
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
})

type Look = 'file' | 'check'

function Importing({
  options,
  unitId,
  onDone,
  onClose,
}: {
  options: Options
  unitId: string | null
  onDone: (importId: string) => void
  onClose: () => void
}) {
  const phone = useIsMobile()
  const number = useTerm(authTerms.businessNumber)
  const errand = useImport({ options, unitId, onDone })
  const [look, setLook] = useState<Look>('file')
  const [settings, setSettings] = useState(true)
  const { uploaded, ready, check, columnOf, userTypeId, table } = errand
  const found = ready ? check.data : undefined
  const errors = found?.users.errors ?? 0
  const says =
    uploaded === null || table === undefined
      ? null
      : columnOf(NAME) === '' || columnOf(NUMBER) === ''
        ? m.win_wantsColumns({ number })
        : userTypeId === ''
          ? m.win_wantsType()
          : found === undefined
            ? check.isError
              ? m.win_wantsMending()
              : m.win_checking()
            : errors > 0
              ? m.win_wantsRows({ count: errors })
              : found.users.create === 0
                ? m.win_nobodyNew()
                : m.win_comes({ users: found.users.create, units: found.nodes.created })
  const foot = {
    says,
    ready: found !== undefined && errors === 0 && found.users.create > 0,
    key: m.win_act(),
    disabled:
      found === undefined ||
      errors > 0 ||
      found.users.create === 0 ||
      check.isFetching ||
      errand.committing,
    onAct: errand.commit,
  }
  if (uploaded === null) {
    return (
      <WorkBody
        first={null}
        second={{ name: m.win_title(), body: <FileStep errand={errand} /> }}
        foot={foot}
        onClose={onClose}
      />
    )
  }
  const looks = [
    { value: 'file' as const, label: m.win_contents() },
    { value: 'check' as const, label: m.win_result() },
  ]
  return (
    <WorkBody
      tabs={
        phone && (
          <Tabs
            value={settings ? 'settings' : look}
            onValueChange={(next) => {
              setSettings(next === 'settings')
              if (next !== 'settings') setLook(next as Look)
            }}
          >
            <div {...stylex.props(styles.tabs)}>
              <FolioTabs
                label={m.win_title()}
                chosen={settings ? 'settings' : look}
                tabs={[
                  { value: 'settings', name: m.win_settings() },
                  { value: 'file', name: m.win_contents() },
                  {
                    value: 'check',
                    name: m.win_result(),
                    ...(errors > 0 ? { count: errors, due: true } : {}),
                  },
                ]}
              />
            </div>
          </Tabs>
        )
      }
      first={{
        name: m.win_settings(),
        width: 372,
        away: phone && !settings,
        body: (
          <>
            {!phone && (
              <div {...stylex.props(styles.half)}>
                <h3 {...stylex.props(styles.name)}>{m.win_settings()}</h3>
              </div>
            )}
            <SettingsHalf errand={errand} />
          </>
        ),
      }}
      second={{
        name: m.win_contents(),
        away: phone && settings,
        body: (
          <>
            {!phone && (
              <div {...stylex.props(styles.half)}>
                <Segmented label={m.win_look()} value={look} onChange={setLook} options={looks} />
              </div>
            )}
            {look === 'file' ? <FileHalf errand={errand} /> : <CheckHalf errand={errand} />}
          </>
        ),
      }}
      foot={foot}
      onClose={onClose}
    />
  )
}

export function ImportWindow({
  open,
  unitId,
  onDone,
  onClose,
}: {
  open: boolean
  /** the unit the list is of */
  unitId: string | null
  onDone: (importId: string) => void
  onClose: () => void
}) {
  const query = useApiQuery(directoryApi)
  const options = useQuery({
    ...query.directory.getUserImportOptions.queryOptions({}),
    enabled: open,
    staleTime: 30_000,
  })
  return (
    <WorkWindow
      open={open}
      waits={options.data === undefined && !options.isError}
      testId="import-window"
      width="1080px"
      title={m.win_title()}
      onClose={onClose}
    >
      {options.data !== undefined && (
        <Importing options={options.data} unitId={unitId} onDone={onDone} onClose={onClose} />
      )}
    </WorkWindow>
  )
}
