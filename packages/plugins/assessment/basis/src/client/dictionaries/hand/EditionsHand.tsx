import { useState } from 'react'
import { FolioBody, FolioRise, HandLine } from '@qualy/ui/folio'
import { useLingering } from '@qualy/ui/use-lingering'
import type { Dictionary } from '../../api.ts'
import { editionName } from '../../kit/edition-name.ts'
import { InForce } from '../../kit/EditionsList.tsx'
import { useEditionWords } from '../../kit/use-edition-words.ts'
import { Comparison } from '../editions/EditionsPane.tsx'
import { before, editionsIn } from '../editions/use-comparison.ts'
import * as m from '#messages'

/** the editions of a dictionary in the hand, and what is otherwise in one of them from below */
export function EditionsHand({ dictionary }: { readonly dictionary: Dictionary }) {
  const under = useEditionWords()
  const editions = editionsIn(dictionary)
  const [chosen, setChosen] = useState<string | null>(null)
  const open = useLingering(editions.find(({ id }) => id === chosen) ?? null)
  const from = open === null ? undefined : before(editions, open)
  return (
    <>
      <FolioBody>
        {editions.map((edition) => (
          <HandLine
            key={edition.id}
            name={editionName(edition)}
            beside={edition.id === dictionary.current?.id && <InForce />}
            under={under(edition) || undefined}
            end={m.rows_many({ count: edition.rows })}
            onOpen={() => setChosen(edition.id)}
          />
        ))}
      </FolioBody>
      <FolioRise
        flush
        open={chosen !== null}
        title={
          open === null
            ? ''
            : from === undefined
              ? editionName(open)
              : m.version_againstNamed({ name: editionName(from) })
        }
        onClose={() => setChosen(null)}
      >
        {open !== null && (
          <Comparison
            key={open.id}
            dictionary={dictionary}
            edition={open}
            foot={(changes, pages) => (
              <>
                {changes}
                {pages}
              </>
            )}
          />
        )}
      </FolioRise>
    </>
  )
}
