import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { HistoryIcon, ListChecksIcon, PlusIcon, Share2Icon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Folio, FolioBody, FolioFoot, FolioLevel, FolioSheet } from '@qualy/ui/folio'
import { type MoreAct, MoreMenu } from '@qualy/ui/more-menu'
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

const styles = stylex.create({
  foot: { flexWrap: 'nowrap', paddingBlock: 10 },
  key: { height: 46, flexGrow: 1, flexBasis: 0, fontSize: 16, borderRadius: 11 },
})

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
  publish,
  fileActs,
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
  /** missing for whoever may not publish it; `ask` is, while there is nothing to publish */
  readonly publish: { readonly ask: (() => void) | undefined } | undefined
  /** having the files it was made of, and the list itself as one */
  readonly fileActs: readonly (MoreAct | false)[]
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
                    state,
                    ...(findings === null ? [] : [m.rows_many({ count: findings.rows })]),
                    unit.name,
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
                      (repeated > 0 || narrowed) && {
                        name: narrowed ? m.rows_seeAll() : m.rows_repeatedOf({ count: repeated }),
                        onAct: () => onSight(narrowed ? WHOLE : { ...WHOLE, filter: 'repeated' }),
                      },
                    ],
                    [
                      ...fileActs,
                      {
                        name: m.act_versions(),
                        icon: HistoryIcon,
                        onAct: () => onView('versions'),
                      },
                      { name: m.view_uses(), icon: ListChecksIcon, onAct: () => onView('uses') },
                      keeps &&
                        current !== null && {
                          name: m.view_sharing(),
                          icon: Share2Icon,
                          onAct: onSharing,
                        },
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
          <FolioFoot label={m.rows_title()} xstyle={styles.foot}>
            <Button
              variant="outline"
              className={stylex.props(styles.key).className}
              onClick={() => setAdding(true)}
            >
              <PlusIcon aria-hidden />
              {m.rows_add()}
            </Button>
            {publish?.ask !== undefined && (
              <Button
                data-testid="dictionary-publish-open"
                className={stylex.props(styles.key).className}
                onClick={publish.ask}
              >
                {m.act_publish()}
              </Button>
            )}
          </FolioFoot>
        )}
      </FolioSheet>
    </Folio>
  )
}
