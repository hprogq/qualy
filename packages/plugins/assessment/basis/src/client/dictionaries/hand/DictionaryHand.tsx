import { type ReactNode, useState } from 'react'
import { Folio, FolioBody, FolioFoot, FolioLevel, FolioSheet, FootSpace } from '@qualy/ui/folio'
import { MoreMenu } from '@qualy/ui/more-menu'
import { PageLink } from '@qualy/web-runtime'
import type { Dictionary } from '../../api.ts'
import { DictionaryUses } from '../DictionaryUses.tsx'
import { type View as Sight, WHOLE } from '../grid/view.ts'
import type { View } from '../place.ts'
import type { Findings } from '../sheet/findings.ts'
import type { Sheet } from '../sheet/state.ts'
import type { SheetStore } from '../sheet/store.ts'
import { EditionsHand } from './EditionsHand.tsx'
import { RowsHand } from './RowsHand.tsx'
import * as m from '#messages'

// A dictionary in the hand: its rows, one of which is written at a time and
// saved with that, and everything else of it behind one key. Its fields, and
// a file that is brought in, are left to a desk.

const NAME: Readonly<Record<View, () => string>> = {
  rows: m.rows_title,
  fields: m.fields_title,
  versions: m.view_versions,
  uses: m.view_uses,
}

export function DictionaryHand({
  dictionary,
  state,
  sheet,
  store,
  findings,
  failure,
  onAgain,
  view,
  sight,
  onSight,
  publishKey,
  onSave,
  onView,
  onSharing,
}: {
  readonly dictionary: Dictionary
  readonly state: string
  /** missing for as long as it is on its way */
  readonly sheet: Sheet | null
  /** missing where nothing may be changed */
  readonly store: SheetStore | null
  readonly findings: Findings | null
  readonly failure: unknown
  readonly onAgain: () => void
  readonly view: View
  /** which of its rows are looked at */
  readonly sight: Sight
  readonly onSight: (sight: Sight) => void
  readonly publishKey: ReactNode
  readonly onSave: () => Promise<boolean>
  readonly onView: (view: View) => void
  readonly onSharing: () => void
}) {
  const [adding, setAdding] = useState(false)
  // what is laid out over the width of a desk is not opened here
  const shown = view === 'fields' ? 'rows' : view
  const home = shown === 'rows'
  const { keeps, current, unit } = dictionary
  const repeated = findings?.repeated.length ?? 0
  const narrowed = sight.filter === 'repeated'
  return (
    <Folio label={dictionary.name} opened="">
      <FolioSheet
        level={
          <FolioLevel
            name={home ? dictionary.name : NAME[shown]()}
            crumb={
              home
                ? [
                    unit.name,
                    ...(findings === null ? [] : [m.rows_many({ count: findings.rows })]),
                  ].join(m.dictionary_comma())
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
                      store !== null && { name: m.rows_add(), onAct: () => setAdding(true) },
                      (repeated > 0 || narrowed) && {
                        name: narrowed ? m.rows_seeAll() : m.rows_repeatedOf({ count: repeated }),
                        onAct: () => onSight(narrowed ? WHOLE : { ...WHOLE, filter: 'repeated' }),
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
            sheet={sheet}
            store={store}
            findings={findings}
            failure={failure}
            onAgain={onAgain}
            sight={sight}
            onSight={onSight}
            adding={adding}
            onAdding={setAdding}
            onSave={onSave}
          />
        ) : shown === 'versions' ? (
          <EditionsHand dictionary={dictionary} />
        ) : (
          <FolioBody>
            <DictionaryUses bare dictionaryId={dictionary.id} />
          </FolioBody>
        )}
        {home && store !== null && (
          <FolioFoot acting label={state}>
            <FootSpace>{state}</FootSpace>
            {publishKey}
          </FolioFoot>
        )}
      </FolioSheet>
    </Folio>
  )
}
