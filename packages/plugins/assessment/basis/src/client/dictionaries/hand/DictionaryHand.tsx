import { type ReactNode, useState } from 'react'
import { Folio, FolioBody, FolioFoot, FolioLevel, FolioSheet, FootSpace } from '@qualy/ui/folio'
import { MoreMenu } from '@qualy/ui/more-menu'
import { PageLink } from '@qualy/web-runtime'
import type { Dictionary } from '../../api.ts'
import { DictionaryUses } from '../DictionaryUses.tsx'
import type { View } from '../place.ts'
import type { RowsPlace } from '../reads.ts'
import { RepeatedPane } from '../repeated/RepeatedPane.tsx'
import { EditionsHand } from './EditionsHand.tsx'
import { RowsHand } from './RowsHand.tsx'
import * as m from '#messages'

// A dictionary in the hand: its rows, and everything else of it behind one
// key. Its columns, and a file that is brought in, are left to a desk.

const NAME: Readonly<Record<View, () => string>> = {
  rows: m.rows_title,
  columns: m.columns_title,
  repeated: m.dictionary_repeated,
  versions: m.view_versions,
  uses: m.view_uses,
}

export function DictionaryHand({
  dictionary,
  state,
  rows,
  view,
  place,
  page,
  writable,
  publishKey,
  onView,
  onSharing,
  onPlace,
  onPage,
}: {
  readonly dictionary: Dictionary
  readonly state: string
  /** how many it has */
  readonly rows: number
  readonly view: View
  readonly place: RowsPlace
  /** of the names that stand twice */
  readonly page: number
  readonly writable: boolean
  readonly publishKey: ReactNode
  readonly onView: (view: View) => void
  readonly onSharing: () => void
  readonly onPlace: (place: { readonly search?: string; readonly page?: number }) => void
  readonly onPage: (page: number) => void
}) {
  const [adding, setAdding] = useState(false)
  // what is laid out over the width of a desk is not opened here
  const shown = view === 'columns' ? 'rows' : view
  const home = shown === 'rows'
  const { keeps, current, draft, unit } = dictionary
  const repeated = (draft ?? current)?.repeated ?? 0
  return (
    <Folio label={dictionary.name} opened="">
      <FolioSheet
        level={
          <FolioLevel
            name={home ? dictionary.name : NAME[shown]()}
            crumb={
              home
                ? [unit.name, m.rows_many({ count: rows })].join(m.dictionary_comma())
                : shown === 'repeated' && repeated > 0
                  ? [dictionary.name, m.dictionary_repeatedMany({ count: repeated })].join(
                      m.dictionary_comma(),
                    )
                  : dictionary.name
            }
            back={({ className, children }) =>
              home ? (
                <PageLink
                  page="assessment-basis/dictionaries"
                  className={className}
                  aria-label={m.dictionary_back()}
                >
                  {children}
                </PageLink>
              ) : (
                <button
                  type="button"
                  className={className}
                  aria-label={m.dictionary_backToRows()}
                  onClick={() => onView('rows')}
                >
                  {children}
                </button>
              )
            }
            keys={
              home && (
                <MoreMenu
                  label={m.act_more()}
                  groups={[
                    [
                      writable && { name: m.rows_add(), onAct: () => setAdding(true) },
                      keeps && {
                        name:
                          repeated > 0
                            ? m.dictionary_repeatedOf({ count: repeated })
                            : m.dictionary_repeated(),
                        onAct: () => onView('repeated'),
                      },
                    ],
                    [
                      { name: m.view_versions(), onAct: () => onView('versions') },
                      { name: m.view_uses(), onAct: () => onView('uses') },
                      keeps && current !== null && { name: m.view_sharing(), onAct: onSharing },
                    ],
                  ]}
                />
              )
            }
          />
        }
      >
        {shown === 'rows' ? (
          <RowsHand
            dictionaryId={dictionary.id}
            place={place}
            writable={writable}
            adding={adding}
            onAdding={setAdding}
            onPlace={onPlace}
          />
        ) : shown === 'repeated' ? (
          <FolioBody>
            <RepeatedPane
              bare
              dictionaryId={dictionary.id}
              page={page}
              writable={writable}
              onPage={onPage}
            />
          </FolioBody>
        ) : shown === 'versions' ? (
          <EditionsHand dictionary={dictionary} />
        ) : (
          <FolioBody>
            <DictionaryUses bare dictionaryId={dictionary.id} />
          </FolioBody>
        )}
        {home && publishKey !== null && (
          <FolioFoot acting label={state}>
            <FootSpace>{state}</FootSpace>
            {publishKey}
          </FolioFoot>
        )}
      </FolioSheet>
    </Folio>
  )
}
