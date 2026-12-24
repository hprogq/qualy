import { useMemo } from 'react'
import { DropdownMenuItem } from '@qualy/ui/dropdown-menu'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { FilePenLineIcon } from 'lucide-react'
import type { FormulaVersionDetail } from '../../api.ts'
import { formulaApi } from '../api.ts'
import { formulaLanguage } from '../language/index.ts'
import type { Compilation } from '../language/use-compilation.ts'
import { verdictOf, type Tried } from '../language/use-outcomes.ts'
import { Digest, Facts, FrozenPending, RestoreKey } from './frozen-parts.tsx'
import { frozenExamples } from '../draft/content.ts'
import { FrozenView, type FrozenPlace } from './FrozenView.tsx'
import { ReleaseInfoPopover, type ReleaseInfo } from './ReleaseInfoPopover.tsx'
import * as m from '#messages'

// One publication: the formula as it was frozen, with what its examples came
// to on the day. A try runs the very program that scores by it, which comes
// with it, and never one compiled again.

const NONE: ReadonlyMap<string, Tried> = new Map()

/** a hash is read by its head; a version number is read whole */
const factOf = (value: string) => (/^[0-9a-f]{32,}$/.test(value) ? <Digest value={value} /> : value)

/** the program that came with the version, as if it had just been compiled */
const compiledIn = ({
  program,
  source,
  parameters,
}: Pick<FormulaVersionDetail, 'program' | 'source' | 'parameters'>): Compilation => ({
  state: 'done',
  compiled: {
    source,
    parameters,
    problems: [],
    program: {
      program: Uint8Array.from(atob(program), (character) => character.charCodeAt(0)),
      parameters,
    },
  },
})

export function ReleaseView({
  place,
  versionNo,
  latestVersionNo,
  onRestore,
  onEditInfo,
}: {
  readonly place: FrozenPlace
  readonly versionNo: number
  readonly latestVersionNo: number | null
  readonly onRestore: (release: { versionNo: number; name: string }) => void
  /** opens this publication's name and notes for rewriting */
  readonly onEditInfo: (release: ReleaseInfo) => void
}) {
  const query = useApiQuery(formulaApi)
  const read = useQuery(
    query.assessmentFormula.getFormulaVersion.queryOptions({
      params: { functionId: place.functionId, versionNo: String(versionNo) },
    }),
  )
  const version = read.data?.version
  const examples = useMemo(() => (version === undefined ? [] : frozenExamples(version)), [version])
  const compilation = useMemo(
    (): Compilation => (version === undefined ? { state: 'working' } : compiledIn(version)),
    [version],
  )
  const tried = useMemo(
    () =>
      version === undefined
        ? NONE
        : new Map(
            version.exampleReport.map((row, index): [string, Tried] => [
              String(index),
              { verdict: verdictOf(row.expected, row), outcome: row, fresh: true },
            ]),
          ),
    [version],
  )
  const passed =
    version !== undefined && [...tried.values()].every(({ verdict }) => verdict === 'passed')
  const name = version?.releaseName ?? ''

  return (
    <FrozenView
      place={place}
      kind="release"
      number={versionNo}
      title={name}
      badge={versionNo === latestVersionNo ? m.version_latest() : null}
      about={m.history_releaseOrdinal({ number: versionNo })}
      gate={{ tone: passed ? 'good' : 'quiet', words: name }}
      content={version}
      examples={examples}
      compilation={compilation}
      tried={tried}
      pending={
        <FrozenPending
          read={read}
          missing="ASSESSMENT_FORMULA_VERSION_NOT_FOUND"
          onBack={place.onBack}
        />
      }
      sourceLabel={m.release_source()}
      examplesTone={passed ? 'good' : 'quiet'}
      examplesEmpty={m.release_noReport()}
      exampleHint={m.editor_releaseCaseHint()}
      facts={{
        label: m.release_environmentTab(),
        content:
          version === undefined ? null : (
            <Facts
              testId="formula-release-environment"
              items={[
                [
                  m.release_envLanguage(),
                  formulaLanguage(version.language)?.name ?? version.language,
                ],
                ...Object.entries(version.toolchain).map(
                  ([tool, what]) => [tool, factOf(what)] as const,
                ),
                [m.release_envProgram(), <Digest key="program" value={version.programSha256} />],
                [m.release_envContent(), <Digest key="content" value={version.contentSha256} />],
              ]}
            />
          ),
      }}
      {...(version === undefined
        ? {}
        : {
            infoKey: (
              <ReleaseInfoPopover
                release={version}
                testId="formula-release-info-open"
                onEdit={() => onEditInfo(version)}
              />
            ),
            infoItem: (
              <DropdownMenuItem onSelect={() => onEditInfo(version)}>
                {m.release_infoEdit()}
              </DropdownMenuItem>
            ),
          })}
      restoreKey={
        <RestoreKey
          testId="formula-release-restore"
          wide={place.narrow}
          disabled={place.archived || place.restoring || version === undefined}
          icon={<FilePenLineIcon aria-hidden />}
          onRestore={() => onRestore({ versionNo, name })}
        >
          {m.release_restore()}
        </RestoreKey>
      }
    />
  )
}
