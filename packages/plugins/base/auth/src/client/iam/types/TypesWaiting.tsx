import {
  AsidePart,
  AsideWaits,
  ContentsGap,
  ContentsLine,
  ContentsWaits,
  FolioAside,
  FolioBody,
  FolioHead,
  FolioPage,
  FolioPart,
  FolioSheet,
  FolioSplit,
  HandWaits,
  KeyWaits,
} from '@qualy/ui/folio'
import { AtWidth } from '@qualy/ui/at-width'
import { Outline, Words } from '@qualy/ui/outline'
import { actLog, type ActLogContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot, usePageQueryState, useSlotOffered } from '@qualy/web-runtime'
import { TickCardsWait } from '@qualy/web-table/tick-cards'
import { TickWaits } from '@qualy/web-table/tick-table'
import { WaysWait } from './TypeSheet.tsx'
import * as m from '#messages'

// The kinds of people before they are here, all of them or the one that is
// open: the parts of the page by their names.

const nothing = () => {}

export function TypesWaiting() {
  const readable = useSlotOffered(actLog)
  const [typeId] = usePageQueryState('type')
  const [view] = usePageQueryState('view')
  const log = view === 'log' && readable
  const one = !log && typeId !== ''
  return (
    <FolioPage
      title={m.types_title()}
      note={m.types_peopleNote()}
      opened={log ? view : typeId}
      lines={
        <>
          <ContentsLine
            id="all"
            tall
            strong
            name={m.types_all()}
            chosen={!log && !one}
            onPick={nothing}
          />
          {readable && <ContentsLine id="log" name={m.log()} chosen={log} onPick={nothing} />}
          <ContentsGap />
          <ContentsWaits depths={[0, 0, 0, 0, 0]} />
        </>
      }
    >
      <FolioSheet>
        <Outline label={commonMessages.state_loading()}>
          <FolioHead
            ruled
            page={m.types_title()}
            title={one ? <Words w={72} h={16} /> : log ? m.log() : m.types_all()}
            contentsLabel={m.types_choose()}
            {...(log ? {} : { tools: <KeyWaits w={118} /> })}
          />
          {log ? (
            <FolioBody>
              <UiSlot
                token={actLog}
                context={{ kinds: ['auth.user-type'] } satisfies ActLogContext}
              />
            </FolioBody>
          ) : one ? (
            <FolioSplit>
              <FolioBody>
                <FolioPart name={m.types_ways()}>
                  <WaysWait />
                </FolioPart>
                <FolioPart ruled name={m.types_units()}>
                  <TickCardsWait />
                </FolioPart>
              </FolioBody>
              <FolioAside label={m.types_about()}>
                <AsidePart first>
                  <AsideWaits />
                </AsidePart>
              </FolioAside>
            </FolioSplit>
          ) : (
            <FolioBody>
              <AtWidth from={768}>
                <FolioPart last>
                  <TickWaits
                    under
                    corner={m.types_column()}
                    first={150}
                    least={58}
                    rows={5}
                    cols={10}
                  />
                </FolioPart>
              </AtWidth>
              <AtWidth below={768}>
                <HandWaits rows={5} />
              </AtWidth>
            </FolioBody>
          )}
        </Outline>
      </FolioSheet>
    </FolioPage>
  )
}
