import { useMemo, useState } from 'react'
import { Folio, FolioSheet } from '@qualy/ui/folio'
import { downloadText, fileNameOf } from '@qualy/ui/download'
import { toast } from '@qualy/ui/toast'
import { useLocale } from '@qualy/web-i18n'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import type { FormulaRevisionDetail, FormulaVersionDetail } from '../../api.ts'
import { formulaChanges } from '../../changes.ts'
import { formulaApi } from '../api.ts'
import { savedForm } from '../draft/content.ts'
import type { RestoreFrom } from '../draft/use-saving.ts'
import type { LanguageState } from '../language/use-language.ts'
import { useShortWhen } from '../library/library-styles.ts'
import { changeWords } from '../words/change-words.ts'
import { PhoneFrame } from '../phone/PhoneFrame.tsx'
import type { Bench } from '../workbench/bench.ts'
import { stateKey, type StatePlace } from '../workbench/place.ts'
import { Course } from './Course.tsx'
import { StateFactsDialog, type StateFacts } from './StateFactsDialog.tsx'
import { StateSheet, type ShownState } from './StateSheet.tsx'
import { useHistory, useStateContent } from './use-history.ts'
import type { Frozen } from './use-scores.ts'
import { VersionInfoDialog } from './VersionInfoDialog.tsx'
import { VersionSharingDialog } from './VersionSharingDialog.tsx'
import * as m from '#messages'

/** what became of the formula, and any state of it to look at, compare and go back to */
export function VersionsPlace({
  bench,
  language,
  of,
  draftWords,
  restoring,
  phone,
  onRestore,
  onChanged,
}: {
  readonly bench: Bench
  readonly language: LanguageState
  /** null: whichever is worth looking at first */
  readonly of: StatePlace | null
  /** how the draft stands, as the rail says it */
  readonly draftWords: string
  readonly restoring: boolean
  /** the course and a state of it one after the other, each on the whole window */
  readonly phone: boolean
  readonly onRestore: (from: RestoreFrom, name: string) => void
  /** something of a version was rewritten */
  readonly onChanged: () => void
}) {
  const { formula, draft, archived } = bench
  const { id: functionId, latestVersionNo } = formula
  const query = useApiQuery(formulaApi)
  const locale = useLocale()
  const when = useShortWhen()
  const history = useHistory(functionId)
  const { course, entries, read } = history
  const now = useMemo((): Frozen => savedForm(draft.content), [draft.content])

  const chosen: StatePlace =
    of ??
    (latestVersionNo === null ? { kind: 'draft' } : { kind: 'release', versionNo: latestVersionNo })
  const releaseAt = (versionNo: number) =>
    course.flatMap((entry) =>
      entry.kind === 'release' && entry.version.versionNo === versionNo ? [entry.version] : [],
    )[0]
  const revisionAt = entries.findIndex(
    ({ revisionNo }) => chosen.kind === 'revision' && revisionNo === chosen.revisionNo,
  )

  // ---- the state there was before it ------------------------------------------
  const earlier = ((): StatePlace | null => {
    switch (chosen.kind) {
      case 'draft':
        return latestVersionNo === null ? null : { kind: 'release', versionNo: latestVersionNo }
      case 'release':
        return chosen.versionNo > 1 ? { kind: 'release', versionNo: chosen.versionNo - 1 } : null
      case 'revision': {
        const older = revisionAt < 0 ? undefined : entries[revisionAt + 1]
        return older === undefined ? null : { kind: 'revision', revisionNo: older.revisionNo }
      }
    }
  })()
  const state = useStateContent(functionId, chosen, now)
  const against = useStateContent(functionId, earlier, now)
  const againstRelease =
    earlier?.kind === 'release' ? (against.content as FormulaVersionDetail | undefined) : undefined

  // ---- who may offer a version to others --------------------------------------
  // a version offered to nobody, by somebody who may offer it to nobody, has no
  // audience to manage
  const release =
    chosen.kind === 'release'
      ? ((state.content as FormulaVersionDetail | undefined) ?? releaseAt(chosen.versionNo))
      : undefined
  const shareOptions = useQuery({
    ...query.assessmentFormula.listFormulaShareOptions.queryOptions({ query: {} }),
    enabled: chosen.kind === 'release',
  })
  const listed = chosen.kind === 'release' ? releaseAt(chosen.versionNo) : undefined
  const mayShare = (shareOptions.data?.nodes.length ?? 0) > 0 || (listed?.sharedCount ?? 0) > 0

  const [renaming, setRenaming] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [facts, setFacts] = useState(false)

  const revision = revisionAt < 0 ? undefined : entries[revisionAt]
  const savedAt =
    revision?.savedAt ??
    (chosen.kind === 'revision'
      ? (state.content as FormulaRevisionDetail | undefined)?.savedAt
      : undefined)
  const shown: ShownState = {
    content: state.content,
    error: state.error,
    retry: state.retry,
    versionNo: chosen.kind === 'release' ? chosen.versionNo : null,
    isDraft: chosen.kind === 'draft',
    ...(chosen.kind === 'draft'
      ? { title: m.history_current(), about: draftWords, column: m.state_draftColumn() }
      : chosen.kind === 'release'
        ? {
            title: release?.releaseName ?? '',
            about: release?.releaseNotes ?? null,
            column: m.state_this(),
          }
        : {
            title: savedAt === undefined ? '' : m.history_savedAt({ when: when(savedAt, locale) }),
            about: null,
            column: m.state_thisSave(),
          }),
  }
  const earlierName =
    againstRelease?.releaseName ??
    (earlier?.kind === 'release' ? releaseAt(earlier.versionNo)?.releaseName : undefined)
  const before =
    earlier === null
      ? null
      : earlier.kind === 'release'
        ? {
            // what it is called may take a moment longer than the page
            name:
              earlierName === undefined
                ? m.state_compareEarlier()
                : m.state_compareWith({ name: earlierName }),
            column: earlierName ?? '',
            content: against.error === null ? against.content : null,
          }
        : {
            name: m.state_compareSave(),
            column: m.state_before(),
            content: against.error === null ? against.content : null,
          }

  const restoreFrom: RestoreFrom | null =
    chosen.kind === 'release'
      ? { kind: 'published-version', versionNo: chosen.versionNo }
      : chosen.kind === 'revision'
        ? { kind: 'draft-revision', revisionNo: chosen.revisionNo }
        : null
  const download = () => {
    if (state.content === undefined || state.content === null) return
    const filename = fileNameOf(
      [formula.name, shown.title],
      `.${bench.language.client?.extension ?? 'txt'}`,
    )
    downloadText({
      filename,
      text: state.content.source,
      type: 'text/plain;charset=utf-8',
    })
    toast.success(m.editor_downloaded({ file: filename }))
  }
  // the draft against what was published last, which is what is still to come
  const ahead =
    latestVersionNo === null || againstRelease === undefined || chosen.kind !== 'draft'
      ? null
      : changeWords(formulaChanges(againstRelease, now))

  const courseLines = (
    <Course
      history={history}
      // in the hand nothing is open beside the list
      chosen={phone ? null : chosen}
      titled={!phone}
      draft={{ at: formula.updatedAt, words: ahead ?? draftWords }}
      onPick={(next) => bench.onGo({ kind: 'versions', of: next })}
    />
  )
  const sheet = (
    <StateSheet
      key={stateKey(chosen)}
      functionId={functionId}
      language={language}
      languageId={formula.draft.language}
      shown={shown}
      titled={!phone}
      before={before}
      draft={now}
      acts={{
        onRestore:
          archived || restoreFrom === null ? null : () => onRestore(restoreFrom, shown.title),
        restoring,
        onEdit: chosen.kind === 'draft' && !archived ? () => bench.onGo({ kind: 'code' }) : null,
        onShare: chosen.kind === 'release' && mayShare ? () => setSharing(true) : null,
        onDownload: state.content === undefined || state.content === null ? null : download,
        onRename:
          chosen.kind === 'release' && release !== undefined ? () => setRenaming(true) : null,
        onFacts:
          chosen.kind === 'draft' || state.content === undefined ? null : () => setFacts(true),
      }}
    />
  )
  return (
    <>
      {phone ? (
        <PhoneFrame
          name={of === null ? m.history_title() : shown.title}
          onBack={() => bench.onGo(of === null ? { kind: 'code' } : { kind: 'versions', of: null })}
          bare={of === null}
        >
          {of === null ? courseLines : sheet}
        </PhoneFrame>
      ) : (
        <Folio
          wide="dated"
          opened={stateKey(chosen)}
          label={m.history_title()}
          contents={courseLines}
        >
          <FolioSheet label={shown.title}>{sheet}</FolioSheet>
        </Folio>
      )}
      {release !== undefined && (
        <>
          <VersionInfoDialog
            open={renaming}
            functionId={functionId}
            version={release}
            onClose={() => setRenaming(false)}
            onSaved={() => {
              onChanged()
              void read.refetch()
            }}
          />
          <VersionSharingDialog
            open={sharing}
            functionId={functionId}
            version={{ versionNo: release.versionNo, name: release.releaseName }}
            onClose={() => setSharing(false)}
            onSaved={() => {
              onChanged()
              void read.refetch()
            }}
          />
        </>
      )}
      <StateFactsDialog
        open={facts}
        facts={
          state.content === undefined || state.content === null || chosen.kind === 'draft'
            ? null
            : ((chosen.kind === 'release'
                ? { kind: 'release', version: state.content }
                : { kind: 'revision', revision: state.content }) as StateFacts)
        }
        onClose={() => setFacts(false)}
      />
    </>
  )
}
