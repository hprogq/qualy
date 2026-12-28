import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { UiSlot, usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Folio, FolioAside, FolioBody, FolioHead, FolioSheet, FolioSplit } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { ownClaimsNoteSlot } from '../../surfaces.ts'
import { pathOf } from '../claims/model.ts'
import { useClaimHand } from '../claims/own/hand.ts'
import { OwnClaimHost } from '../claims/own/OwnClaimHost.tsx'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import { mayBegin } from './choices.ts'
import { ALL, LOG } from './figures.ts'
import { ItemNeeds } from './ItemNeeds.tsx'
import { FindClaims, FreshKey, Lists, ScoreNotice } from './ListParts.tsx'
import { countedOf, NONE, useListQuery, useNewSince } from './list-query.ts'
import { useLogQuery } from './log-query.ts'
import { LogPanel, LogTools } from './LogPanel.tsx'
import { Until } from '../times/Until.tsx'
import { MineContents } from './MineContents.tsx'
import { MinePhone } from './MinePhone.tsx'
import { NewClaim } from './NewClaim.tsx'
import { partsOf } from './parts.ts'
import { StateStrip } from './StateStrip.tsx'
import { filedOn, treeOf } from './tree.ts'
import type { MineView } from './view.ts'
import * as m from '#messages'

// A participant's claims in a round: everything at once, what was done, or
// one question, chosen on the left and read on the right.
//
// What is open and what the list is narrowed to are in the address, so the
// page is left and come back to as it was.

const styles = stylex.create({
  note: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 14 },
  body: {
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    paddingBlockEnd: 48,
  },
})

export function MineFolio({ own }: { own: OwnClaims }) {
  const sections = useMemo(
    () =>
      treeOf({
        items: own.items,
        groups: own.groups,
        claims: own.claims,
        standing: own.standing,
      }),
    [own.items, own.groups, own.claims, own.standing],
  )
  const [open] = usePageQueryState('open')
  const query = useListQuery()
  const asked = useLogQuery()
  const [logged, setLogged] = useState<readonly string[]>([])
  const item = own.items.find((one) => one.id === open) ?? null
  const scope = open === LOG ? LOG : item === null ? ALL : item.id
  const here = useMemo(
    () => (item === null ? own.claims : own.claims.filter((claim) => claim.item.id === item.id)),
    [own.claims, item],
  )
  const among = useNewSince(query.fresh, own.claims)
  const news = useNewSince(true, own.claims) ?? NONE
  const parts = partsOf(
    here,
    own.stages,
    item === null
      ? { find: query.find, only: query.only, among, news }
      : { find: '', only: null, among: null, news },
  )
  const shown =
    scope === LOG ? logged : parts.flatMap((part) => part.claims.map((claim) => claim.id))
  return (
    <OwnClaimHost own={own} among={shown}>
      <AtWidth from={768}>
        <Desk
          own={own}
          sections={sections}
          scope={scope}
          item={item}
          here={here}
          parts={parts}
          query={query}
          asked={asked}
          onLogged={setLogged}
        />
      </AtWidth>
      <AtWidth below={768}>
        <MinePhone
          own={own}
          sections={sections}
          scope={scope}
          item={item}
          here={here}
          parts={parts}
          query={query}
          asked={asked}
          onLogged={setLogged}
        />
      </AtWidth>
    </OwnClaimHost>
  )
}

function Desk({ own, sections, scope, item, here, parts, query, asked, onLogged }: MineView) {
  const update = usePageQueryUpdate()
  const hand = useClaimHand()
  const listed = own.claims.filter((claim) => claim.state !== 'gone')
  const fresh = own.claims.filter((claim) => claim.fresh).length
  const go = (id: string) =>
    update({ open: id, state: '', fresh: '', kind: '', item: '', within: '', detail: '' })
  const title = scope === LOG ? m.mine_log() : item === null ? m.mine_all() : item.title
  const path = item === null ? [] : pathOf(item, own.groups)
  const begins =
    item === null
      ? scope === ALL && mayBegin(own, sections)
      : !own.closed &&
        filedOn(item) &&
        own.gates.get(item.id)?.create.state === 'available' &&
        (item.maxEntries === null ||
          here.filter((claim) => claim.state !== 'gone').length < item.maxEntries)
  return (
    <Folio
      wide
      opened={scope}
      label={m.mine_contents()}
      contents={<MineContents sections={sections} open={scope} count={listed.length} onOpen={go} />}
    >
      <FolioSheet label={title}>
        <FolioHead
          page={m.entry_tab()}
          title={title}
          {...(item === null ? {} : { crumb: path.join(' / ') })}
          {...(scope === LOG
            ? {}
            : {
                note: (
                  <span {...stylex.props(styles.note)}>
                    <Until
                      batchId={own.batch.id}
                      code="assessment.entry.submit"
                      {...(item === null ? {} : { item: item.title })}
                    />
                    {scope === ALL && (
                      <UiSlot
                        token={ownClaimsNoteSlot}
                        context={{ batchId: own.batch.id, shown: 'line' }}
                      />
                    )}
                    {scope === ALL && <FreshKey query={query} many={fresh} />}
                  </span>
                ),
              })}
          contentsLabel={m.mine_contents()}
          tools={
            scope === LOG ? undefined : (
              <>
                {item === null && <FindClaims query={query} />}
                {begins &&
                  (item === null ? (
                    <NewClaim own={own} sections={sections} />
                  ) : (
                    <Button
                      data-testid="file-claim"
                      disabled={hand.busy}
                      onClick={() => hand.file(item)}
                    >
                      {(item.itemType === 'declaration' ? m.entry_declare : m.mine_new)()}
                    </Button>
                  ))}
              </>
            )
          }
          ruled
        >
          {scope === LOG ? (
            <LogTools own={own} asked={asked} />
          ) : (
            item === null && (
              <StateStrip
                counted={countedOf(listed)}
                closed={own.closed}
                only={query.only}
                onOnly={query.setOnly}
                onOpen={hand.open}
              />
            )
          )}
        </FolioHead>
        <FolioSplit>
          <FolioBody xstyle={styles.body} data-testid="mine-body">
            {scope === ALL && (
              <UiSlot
                token={ownClaimsNoteSlot}
                context={{ batchId: own.batch.id, shown: 'block' }}
              />
            )}
            {scope !== LOG && <ScoreNotice own={own} />}
            {scope === LOG ? (
              <LogPanel own={own} asked={asked} onRows={onLogged} />
            ) : (
              <Lists own={own} item={item} here={here} parts={parts} query={query} />
            )}
          </FolioBody>
          {item !== null && (
            <FolioAside label={m.mine_needs()}>
              <ItemNeeds own={own} item={item} />
            </FolioAside>
          )}
        </FolioSplit>
      </FolioSheet>
    </Folio>
  )
}
