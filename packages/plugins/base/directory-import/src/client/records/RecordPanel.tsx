import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FileSpreadsheetIcon, FileXIcon } from 'lucide-react'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { DetailFace, DetailFrame, type SheetPlace } from '@qualy/ui/drawer'
import { FactList, FolioLines, FolioPart, LineOf } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { OutlineForm } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { isApiErrorCode } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { directoryApi } from '../api.ts'
import { RecordActs } from './RecordActs.tsx'
import { RecordPeople } from './RecordPeople.tsx'
import { isTakenBack } from './RecordsView.tsx'
import { RecordUnits } from './RecordUnits.tsx'
import * as m from '#messages'

// What one file came to: whom and which units it made, what has become of them
// since, and the two ways of taking it back.

const PEOPLE = 'people'
const UNITS = 'units'

const styles = stylex.create({
  mark: {
    display: 'grid',
    width: 44,
    height: 44,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 11,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  glyph: { width: 21, height: 21 },
  soft: { color: tokens.surfaceMutedForeground },
  quiet: { color: tokens.mutedForeground },
  waits: { paddingBlockStart: 20 },
  what: { minWidth: 0, flexGrow: 1 },
  under: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  note: { margin: 0, marginBlockStart: 12, fontSize: 13, color: tokens.mutedForeground },
})

export function RecordPanel({
  importId,
  place,
  onClose,
  onChanged,
}: {
  importId: string | null
  place: SheetPlace | null
  onClose: () => void
  onChanged: () => Promise<unknown>
}) {
  // what it was about stays in it while it goes away
  const shown = useLingering(importId)
  return (
    <DetailFrame open={importId !== null} onClose={onClose} rises data-testid="import-record">
      {shown !== null && (
        <Face importId={shown} place={place} onClose={onClose} onChanged={onChanged} />
      )}
    </DetailFrame>
  )
}

function Face({
  importId,
  place,
  onClose,
  onChanged,
}: {
  importId: string
  place: SheetPlace | null
  onClose: () => void
  onChanged: () => Promise<unknown>
}) {
  const query = useApiQuery(directoryApi)
  const failures = useLoadFailure()
  const when = useWhen()
  const [side, setSide] = useState<string | null>(null)
  const [asking, setAsking] = useState<'reverse' | 'clean' | null>(null)
  const read = useQuery(query.directory.getUserImport.queryOptions({ params: { importId } }))
  const found = read.data
  const made = found?.import
  const gone = read.isError && isApiErrorCode(read.error, 'USER_IMPORT_NOT_FOUND')
  const back = made !== undefined && isTakenBack(made)
  const empty = found?.nodes.some((node) => node.disposition === 'created' && node.present) === true
  return (
    <>
      <DetailFace
        id={importId}
        label={m.records_title()}
        path={m.records_title()}
        title={made?.filename ?? ''}
        ring={
          <span aria-hidden {...stylex.props(styles.mark)}>
            <FileSpreadsheetIcon {...stylex.props(styles.glyph)} />
          </span>
        }
        standing={
          made !== undefined && (
            <>
              <span {...stylex.props(back ? styles.quiet : styles.soft)}>
                {back ? m.record_reversed() : m.rec_stands()}
              </span>
              <span {...stylex.props(styles.soft)}>{made.actorName}</span>
              <span {...stylex.props(styles.soft)}>{when.moment(Date.parse(made.createdAt))}</span>
            </>
          )
        }
        facts={
          made === undefined
            ? []
            : [
                { name: m.rec_users(), value: m.many({ count: made.createdUserCount }) },
                { name: m.win_existing(), value: m.many({ count: made.existingUserCount }) },
                { name: m.rec_units(), value: m.many({ count: made.createdNodeCount }) },
              ]
        }
        place={place}
        walk={{ previous: m.rec_previous(), next: m.rec_next() }}
        main={{
          name: m.rec_glance(),
          content:
            found === undefined || made === undefined ? (
              gone ? (
                <Nothing icon={FileXIcon} title={m.record_missing()} />
              ) : (
                <AsyncSection
                  pending={read.isPending}
                  error={read.isError ? failures.of(read.error) : null}
                  retrying={read.isFetching}
                  loadingLabel={commonMessages.state_loading()}
                  retryLabel={commonMessages.action_retry()}
                  onRetry={() => void read.refetch()}
                  skeleton={
                    <div {...stylex.props(styles.waits)}>
                      <OutlineForm rows={4} />
                    </div>
                  }
                >
                  {null}
                </AsyncSection>
              )
            ) : (
              <>
                <FolioPart>
                  <FactList
                    data-testid="import-facts"
                    of={[
                      [m.win_userType(), made.userTypeName ?? m.rec_typeGone()],
                      [m.win_under(), made.anchorPath],
                      made.chain.length > 1 && [m.rec_levels(), made.chain.join(' / ')],
                      [m.rec_rows(), m.rec_rowsMany({ count: made.sourceRowCount })],
                      [
                        m.rec_now(),
                        made.standing.deleted === 0
                          ? m.rec_allThere({ count: made.standing.living })
                          : m.record_standing(made.standing),
                      ],
                    ]}
                  />
                </FolioPart>
                {found.events.length > 0 && (
                  <FolioPart ruled name={m.record_events()} data-testid="import-events">
                    <FolioLines>
                      {found.events.map((event) => (
                        <LineOf key={event.id} data-event={event.kind}>
                          <span {...stylex.props(styles.what)}>
                            {event.kind === 'reversed'
                              ? m.event_reversed({ count: event.affectedUserCount })
                              : m.event_nodesCleaned({
                                  deleted: event.deletedNodeCount,
                                  retained: event.retainedNodeCount,
                                })}
                            {event.reason !== null && (
                              <span {...stylex.props(styles.under)}>{event.reason}</span>
                            )}
                          </span>
                          <span {...stylex.props(styles.quiet)}>
                            {m.rec_eventBy({
                              name: event.actorName ?? '',
                              when: when.moment(Date.parse(event.createdAt)),
                            })}
                          </span>
                        </LineOf>
                      ))}
                    </FolioLines>
                  </FolioPart>
                )}
              </>
            ),
        }}
        aside={null}
        sides={
          found === undefined
            ? []
            : [
                {
                  id: PEOPLE,
                  name: m.rec_people(),
                  content: <RecordPeople importId={importId} hidden={found.hidden.rows} />,
                },
                {
                  id: UNITS,
                  name: m.rec_unitsSide(),
                  content: <RecordUnits nodes={found.nodes} hidden={found.hidden.nodes} />,
                },
              ]
        }
        side={side ?? undefined}
        onSide={setSide}
        footLabel="import-foot"
        foot={
          made !== undefined && (
            <>
              <Button
                variant="outline"
                disabled={made.standing.living === 0}
                onClick={() => setAsking('reverse')}
              >
                {m.reverse_confirm()}
              </Button>
              <Button variant="outline" disabled={!empty} onClick={() => setAsking('clean')}>
                {m.clean_action()}
              </Button>
            </>
          )
        }
        onClose={onClose}
      />
      <RecordActs
        importId={importId}
        filename={made?.filename ?? ''}
        asking={asking}
        onDone={onChanged}
        onClose={() => setAsking(null)}
      />
    </>
  )
}
