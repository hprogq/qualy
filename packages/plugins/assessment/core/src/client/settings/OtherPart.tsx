import type { ReactNode } from 'react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { PluginSurface } from '@qualy/web-runtime'
import { OutlineForm, Waits } from '@qualy/ui/outline'
import { ResourceState } from '@qualy/ui/resource-state'
import {
  type RoundSettingContext,
  roundSettingFigureSlot,
  type RoundSettingPart,
  roundSettingSlot,
} from '../../surfaces.ts'
import * as m from '#messages'

/** a part of the settings another plugin keeps, in the frame the page gives it */
export function OtherPart({
  id,
  batch,
  editable,
  draw,
}: { readonly id: string } & RoundSettingContext) {
  const none = <ResourceState kind="unavailable" size="section" title={m.settings_partMissing()} />
  return (
    <PluginSurface
      surface={{ kind: 'slot', slot: roundSettingSlot.key, id }}
      props={{ context: { batch, editable, draw } satisfies RoundSettingContext }}
      loading={draw({
        children: (
          <Waits label={commonMessages.state_loading()}>
            <OutlineForm rows={3} />
          </Waits>
        ),
      })}
      fallback={() => draw({ children: none })}
      missing={draw({ children: none })}
    />
  )
}

/** what its line says it holds */
export function OtherFigure({ id, batchId }: { readonly id: string; readonly batchId: string }) {
  return (
    <PluginSurface
      surface={{ kind: 'slot', slot: roundSettingFigureSlot.key, id }}
      props={{ context: { batch: { id: batchId } } }}
      loading={null}
      fallback={() => null}
      missing={null}
    />
  )
}

export type { RoundSettingPart }
export type DrawPart = (part: RoundSettingPart) => ReactNode
