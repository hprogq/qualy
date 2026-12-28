import * as stylex from '@stylexjs/stylex'
import {
  AsidePart,
  ContentsGap,
  ContentsLine,
  ContentsWaits,
  FactWaits,
  FolioAside,
  FolioBody,
  FolioHead,
  FolioKey,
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
import { LinkWaits } from '@qualy/web-table/link-graph'
import { TickCardsWait } from '@qualy/web-table/tick-cards'
import { TickWaits } from '@qualy/web-table/tick-table'
import { flush } from './flush.ts'
import { useTypesBack } from './use-types-back.ts'
import * as m from '#messages'

// The kinds of units before they are here, all of them or the one that is
// open: the parts of the page by their names.

const nothing = () => {}

export function TypesWaiting() {
  const readable = useSlotOffered(actLog)
  const [typeId] = usePageQueryState('type')
  const [view, setView] = usePageQueryState('view', '', { history: 'push' })
  const log = view === 'log' && readable
  const one = !log && typeId !== ''
  const back = useTypesBack()
  return (
    <FolioPage
      title={m.types_title()}
      note={m.types_unitCount()}
      opened={log ? view : typeId}
      back={back}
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
          <ContentsWaits depths={[0, 0, 0, 0, 0, 0, 0]} />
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
            {...(log || one || !readable
              ? {}
              : { handKeys: <FolioKey label={m.log()} onClick={() => setView('log')} /> })}
            {...(log ? {} : { keys: <KeyWaits w={118} /> })}
          />
          {log ? (
            <FolioBody>
              <UiSlot
                token={actLog}
                context={{ kinds: ['org.type', 'org.type-rule'] } satisfies ActLogContext}
              />
            </FolioBody>
          ) : one ? (
            <FolioSplit>
              <FolioBody>
                <FolioPart name={m.types_parents()}>
                  <TickCardsWait />
                </FolioPart>
                <FolioPart ruled name={m.types_children()}>
                  <TickCardsWait />
                </FolioPart>
                <FolioPart ruled last name={m.types_unitsOf()}>
                  {null}
                </FolioPart>
              </FolioBody>
              <FolioAside label={m.types_about()}>
                <AsidePart first name={m.types_info()}>
                  <FactWaits names={[m.types_unitCount(), m.createdAt()]} />
                </AsidePart>
              </FolioAside>
            </FolioSplit>
          ) : (
            <FolioBody>
              <FolioPart name={m.types_levels()} note={m.types_levelsNote()}>
                <LinkWaits />
              </FolioPart>
              <AtWidth from={768}>
                <FolioPart ruled last name={m.types_children()}>
                  <TickWaits corner={m.types_parentColumn()} first={132} least={64} cols={7} />
                </FolioPart>
              </AtWidth>
              <AtWidth below={768}>
                <FolioPart ruled last name={m.types_children()}>
                  <div {...stylex.props(flush)}>
                    <HandWaits />
                  </div>
                </FolioPart>
              </AtWidth>
            </FolioBody>
          )}
        </Outline>
      </FolioSheet>
    </FolioPage>
  )
}
