import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import type { CheckKind } from '../reads.ts'
import type { ClaimsGo } from '../use-claims-go.ts'
import { callingIn } from '../to-check.ts'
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

const styles = stylex.create({
  list: { marginBlockStart: 14 },
  else: {
    margin: 0,
    marginBlockStart: 26,
    paddingInline: { default: 0, [breakpoints.phone]: layout.pageGutter },
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    fontWeight: 600,
  },
})

/** what was found on a question; `on` is the field its claims were compared in */
type FoundOn = RoundFindingsDto['again'][number] & { readonly on?: string }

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
  // what asks for somebody to look stands before what merely differs
  const calling = kind === 'moved' ? found : callingIn(findings, kind)
  const quiet = kind === 'differ' ? findings.differ.filter(({ calls }) => !calls) : []
  const listed = (questions: readonly FoundOn[]): ReactNode =>
    questions.map(({ itemId, many, names, on }) => {
      const said = names.join(m.records_pause())
      const about =
        many > names.length || names.length > NAMED ? m.records_namesMore({ names: said }) : said
      return (
        <FindingGroup
          key={itemId}
          id={itemId}
          name={work.items.find((item) => item.id === itemId)?.title ?? m.queue_question()}
          about={
            names.length === 0
              ? []
              : [on === undefined ? about : m.records_differIn({ on, names: about })]
          }
          says={ofKind(kind, many)}
          onToggle={() => go.toClaims(itemId, 'checks', { check: kind })}
        />
      )
    })
  return (
    <>
      <CheckHead title={KIND_WORD[kind]()} says={SAYS[kind]()} />
      {found.length === 0 ? (
        <Fine>{kind === 'moved' ? m.records_fineMoved() : m.records_fineAll()}</Fine>
      ) : (
        <>
          {calling.length > 0 && (
            <div data-testid="round-checks" {...stylex.props(styles.list)}>
              {listed(calling)}
            </div>
          )}
          {quiet.length > 0 && (
            <section aria-label={m.records_differElse()}>
              <h4 {...stylex.props(styles.else)}>{m.records_differElse()}</h4>
              <div data-testid="round-else" {...stylex.props(styles.list)}>
                {listed(quiet)}
              </div>
            </section>
          )}
        </>
      )}
    </>
  )
}
