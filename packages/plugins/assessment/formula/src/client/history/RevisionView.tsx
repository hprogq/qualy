import { useMemo } from 'react'
import { useLocale } from '@qualy/web-i18n'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { HistoryIcon } from 'lucide-react'
import { emptyContent } from '../../content.ts'
import { formulaApi } from '../api.ts'
import { useCompilation } from '../language/use-compilation.ts'
import { useOutcomes } from '../language/use-outcomes.ts'
import { fullWhen } from '../library/library-styles.ts'
import { Facts, FrozenPending, RestoreKey } from './frozen-parts.tsx'
import { frozenExamples } from '../draft/content.ts'
import { FrozenView, type FrozenPlace } from './FrozenView.tsx'
import { originWords } from './revision-origin.ts'
import * as m from '#messages'

// One saved state of the draft, as it was saved. It is a draft and not a
// publication, so it is compiled and tried the way the draft is. Restoring it
// does not rewind anything: it becomes the draft's newest revision, naming
// this one as where it came from.

const NOTHING = emptyContent('')

export function RevisionView({
  place,
  revisionNo,
  draftRevision,
  onRestore,
}: {
  readonly place: FrozenPlace
  readonly revisionNo: number
  /** the revision the draft is at now: restoring it would change nothing */
  readonly draftRevision: number
  readonly onRestore: (revisionNo: number) => void
}) {
  const query = useApiQuery(formulaApi)
  const locale = useLocale()
  const read = useQuery(
    query.assessmentFormula.getFormulaDraftRevision.queryOptions({
      params: { functionId: place.functionId, revisionNo: String(revisionNo) },
    }),
  )
  const revision = read.data?.revision
  const { source, parameters } = revision ?? NOTHING
  const examples = useMemo(
    () => (revision === undefined ? [] : frozenExamples(revision)),
    [revision],
  )
  const compilation = useCompilation(place.language, source, parameters)
  const tried = useOutcomes(compilation, parameters, examples)
  const current = revisionNo === draftRevision
  const origin =
    revision === undefined ? null : (originWords(revision) ?? m.history_revisionSaved())

  return (
    <FrozenView
      place={place}
      kind="revision"
      number={revisionNo}
      title={m.history_revisionNumber({ number: revisionNo })}
      badge={current ? m.history_revisionCurrent() : null}
      about={origin}
      gate={{ tone: 'quiet', words: current ? m.history_revisionCurrent() : (origin ?? '') }}
      content={revision}
      examples={examples}
      compilation={compilation}
      tried={tried}
      pending={
        <FrozenPending
          read={read}
          missing="ASSESSMENT_FORMULA_DRAFT_REVISION_NOT_FOUND"
          onBack={place.onBack}
        />
      }
      sourceLabel={m.revision_source()}
      examplesEmpty={m.revision_noExamples()}
      exampleHint={m.revision_caseHint()}
      facts={{
        label: m.revision_info(),
        content:
          revision === undefined ? null : (
            <Facts
              testId="formula-revision-details"
              items={[
                [m.revision_origin(), origin],
                [m.revision_savedAt(), fullWhen(revision.savedAt, locale)],
                [m.revision_savedBy(), revision.savedByName ?? m.templates_authorUnknown()],
              ]}
            />
          ),
      }}
      restoreKey={
        <RestoreKey
          testId="formula-revision-restore"
          wide={place.narrow}
          disabled={place.archived || place.restoring || current || revision === undefined}
          icon={<HistoryIcon aria-hidden />}
          onRestore={() => onRestore(revisionNo)}
        >
          {m.revision_restore()}
        </RestoreKey>
      }
    />
  )
}
