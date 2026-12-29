import { useState } from 'react'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioRise, HandLine } from '@qualy/ui/folio'
import { useLingering } from '@qualy/ui/use-lingering'
import type { Charter, Edition } from '../../api.ts'
import { editionName } from '../../kit/edition-name.ts'
import { InForce } from '../../kit/EditionsList.tsx'
import { Facts } from '../../kit/Facts.tsx'
import { useEditionWords } from '../../kit/use-edition-words.ts'
import { ComparedClauses } from '../ComparedClauses.tsx'
import { useCompared } from '../use-compared.ts'
import * as m from '#messages'

function Differences({ charter, of }: { readonly charter: Charter; readonly of: Edition }) {
  const compared = useCompared(charter, of, false)
  return (
    <ComparedClauses of={compared}>
      {compared.sums.length > 0 && (
        <p>
          <Facts facts={compared.sums} />
        </p>
      )}
    </ComparedClauses>
  )
}

/** the editions of a charter in the hand, and what each says otherwise than the one before it from below */
export function VersionsHand({
  charter,
  onOpen,
}: {
  readonly charter: Charter
  /** opens the clauses of one of them */
  readonly onOpen: (edition: Edition) => void
}) {
  const under = useEditionWords()
  const { editions, current, withdrawn } = charter
  const [chosen, setChosen] = useState<string | null>(null)
  const open = useLingering(editions.find(({ id }) => id === chosen) ?? null)
  return (
    <>
      <FolioBody>
        {editions.map((edition) => (
          <HandLine
            key={edition.id}
            name={editionName(edition)}
            beside={!withdrawn && edition.id === current?.id && <InForce />}
            under={under(edition) || undefined}
            onOpen={() => setChosen(edition.id)}
          />
        ))}
      </FolioBody>
      <FolioRise
        open={chosen !== null}
        title={open === null ? '' : editionName(open)}
        onClose={() => setChosen(null)}
        foot={
          open !== null && (
            <Button
              variant="outline"
              onClick={() => {
                setChosen(null)
                onOpen(open)
              }}
            >
              {m.version_open()}
            </Button>
          )
        }
      >
        {open !== null && <Differences key={open.id} charter={charter} of={open} />}
      </FolioRise>
    </>
  )
}
