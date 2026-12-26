import * as stylex from '@stylexjs/stylex'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { CheckKinds } from './checks/CheckKinds.tsx'
import { kindsOn, kindsOver, openKind } from './checks/kinds.ts'
import { QuestionChecks } from './checks/QuestionChecks.tsx'
import { RoundChecks } from './checks/RoundChecks.tsx'
import type { Deed } from './deeds.ts'
import type { ClaimsGo } from './use-claims-go.ts'
import type { RoundClaims } from './use-round-claims.ts'
import { ChecksOutline } from './ClaimsOutline.tsx'

const styles = stylex.create({
  fill: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
})

/** what is worth another look: over all questions of the round, or in the one that is open */
export function ChecksPanel({
  work,
  go,
  onOpen,
  onDeed,
}: {
  work: RoundClaims
  go: ClaimsGo
  onOpen: (entryId: string, among?: readonly string[]) => void
  onDeed: (deed: Deed) => void
}) {
  const { place, findings, ofQuestion } = work
  const failures = useLoadFailure()
  const read = place.itemId === null ? findings : ofQuestion
  const kinds =
    place.itemId === null
      ? findings.data === undefined
        ? []
        : kindsOver(findings.data)
      : ofQuestion.data === undefined
        ? []
        : kindsOn(ofQuestion.data)
  const kind = kinds.length === 0 ? null : openKind(place, kinds)
  return (
    <AsyncSection
      pending={read.isPending && !read.isError}
      error={read.isError && read.data === undefined ? failures.of(read.error) : null}
      retrying={read.isFetching}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void read.refetch()}
      xstyle={styles.fill}
      skeleton={<ChecksOutline />}
    >
      {kind !== null && (
        <CheckKinds
          kinds={kinds}
          chosen={kind}
          onChoose={(next) => go.update({ check: next, groups: '' })}
        >
          {place.itemId === null
            ? findings.data !== undefined && (
                <RoundChecks work={work} go={go} kind={kind} findings={findings.data} />
              )
            : ofQuestion.data !== undefined && (
                <QuestionChecks
                  key={`${place.itemId}:${kind}`}
                  work={work}
                  go={go}
                  kind={kind}
                  findings={ofQuestion.data}
                  onOpen={onOpen}
                  onDeed={onDeed}
                />
              )}
        </CheckKinds>
      )}
    </AsyncSection>
  )
}
