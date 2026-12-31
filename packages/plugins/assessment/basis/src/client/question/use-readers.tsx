import { Suspense, useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import type { BoundClause } from './use-bound.ts'
import type { BoundDictionary } from './use-dictionaries.ts'
import { ClauseWindow, DictionaryWindow } from './windows/index.ts'
import * as m from '#messages'

const styles = stylex.create({ leave: { height: 44, color: tokens.danger } })

type Read =
  | { readonly kind: 'charter'; readonly charterId: string; readonly clauseId?: string }
  | { readonly kind: 'dictionary'; readonly dictionary: BoundDictionary }

export interface Readers {
  readonly read: (what: Read) => void
  /** the windows, to stand beside whatever opens them */
  readonly windows: ReactNode
}

/** what a question goes by, opened to be read at length */
export const useReaders = (
  batchId: string,
  clauses: readonly BoundClause[],
  /** lets go of a dictionary where it is read */
  onLeave?: (dictionaryId: string) => void,
): Readers => {
  const [opened, setOpened] = useState<Read | null>(null)
  // each opening begins where it was asked for
  const [turn, setTurn] = useState(0)
  const shown = useLingering(opened)
  const at = { batchId, open: opened !== null, onClose: () => setOpened(null) }
  return {
    read: (what) => {
      setTurn((count) => count + 1)
      setOpened(what)
    },
    windows: (
      <Suspense fallback={null}>
        {shown?.kind === 'charter' && (
          <ClauseWindow key={turn} {...at} clauses={clauses} first={shown} />
        )}
        {shown?.kind === 'dictionary' && (
          <DictionaryWindow
            key={turn}
            {...at}
            dictionary={shown.dictionary}
            {...(onLeave === undefined
              ? {}
              : {
                  keys: (
                    <Button
                      variant="ghost"
                      className={stylex.props(styles.leave).className}
                      onClick={() => {
                        setOpened(null)
                        onLeave(shown.dictionary.id)
                      }}
                    >
                      {m.basis_leaveHint()}
                    </Button>
                  ),
                })}
          />
        )}
      </Suspense>
    ),
  }
}
