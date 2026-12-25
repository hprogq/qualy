import type { CheckKind } from '../reads.ts'
import type { ClaimsGo } from '../use-claims-go.ts'
import type { RoundClaims, RoundFindingsDto } from '../use-round-claims.ts'
import { CheckHead, Fine } from './CheckText.tsx'
import { FindingGroup } from './FindingGroup.tsx'
import { KIND_WORD, ofKind } from './kinds.ts'
import * as m from '#messages'

const SAYS: Readonly<Record<CheckKind, () => string>> = {
  differ: () => m.records_differSays(),
  again: () => m.records_againSays(),
  files: () => m.records_filesSays(),
  moved: () => m.records_movedSays(),
}

/** as many of what was found on a question as are named beside it */
const NAMED = 4

/** what the round has of one kind, question by question, each leading to its own */
export function RoundChecks({
  work,
  go,
  kind,
  findings,
}: {
  work: RoundClaims
  go: ClaimsGo
  kind: CheckKind
  findings: RoundFindingsDto
}) {
  const found = findings[kind]
  return (
    <>
      <CheckHead title={KIND_WORD[kind]()} says={SAYS[kind]()} />
      {found.length === 0 ? (
        <Fine>{kind === 'moved' ? m.records_fineMoved() : m.records_fineAll()}</Fine>
      ) : (
        <div data-testid="round-checks" style={{ marginBlockStart: 14 }}>
          {found.map(({ itemId, many, names }) => (
            <FindingGroup
              key={itemId}
              id={itemId}
              name={work.items.find((item) => item.id === itemId)?.title ?? m.queue_question()}
              {...(names.length === 0
                ? {}
                : {
                    about:
                      many > names.length || names.length > NAMED
                        ? m.records_namesMore({ names: names.join(m.records_pause()) })
                        : names.join(m.records_pause()),
                  })}
              says={ofKind(kind, many)}
              onToggle={() => go.toClaims(itemId, 'checks', { check: kind })}
            />
          ))}
        </div>
      )}
    </>
  )
}
