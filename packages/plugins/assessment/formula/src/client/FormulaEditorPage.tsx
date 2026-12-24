'use client'
import { useState } from 'react'
import { AtWidth } from '@qualy/ui/at-width'
import {
  LoadFailure,
  ScreenFill,
  isRecordId,
  useApiQuery,
  useLoadFailure,
  usePageRouteParams,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { formulaApi } from './api.ts'
import { FormulaWorkbench } from './workbench/FormulaWorkbench.tsx'
import { InPlaceOfShellBar } from './workbench/workbench-parts.tsx'
import { WorkbenchSkeleton } from './workbench/WorkbenchSkeleton.tsx'
import * as m from '#messages'

// Give the workbench the full height from the first paint. The editor has
// its own way back, and navigation can be restored without leaving a draft.
export default function FormulaEditorPage() {
  const [navigation, setNavigation] = useState(false)
  return (
    <InPlaceOfShellBar value={!navigation}>
      <ScreenFill hideNavigation={!navigation} />
      <Opened navigation={navigation} onNavigation={setNavigation} />
    </InPlaceOfShellBar>
  )
}

/** the formula the address names, read */
function Opened({
  navigation,
  onNavigation,
}: {
  readonly navigation: boolean
  readonly onNavigation: (shown: boolean) => void
}) {
  const { functionId } = usePageRouteParams('functionId')
  const query = useApiQuery(formulaApi)
  // an address that cannot name a formula is not asked about
  const shaped = isRecordId(functionId)
  const detail = useQuery({
    ...query.assessmentFormula.getFormulaFunction.queryOptions({ params: { functionId } }),
    enabled: shaped,
  })
  // Not there, not this reader's, or never read at all: the page says so in
  // place of the workbench. Somebody else's formula answers exactly as a
  // missing one does, so the words do not tell the two apart either.
  const loadFailure = useLoadFailure()
  const missing = { title: m.editor_goneTitle(), description: m.editor_goneHint() }
  const absent = shaped
    ? loadFailure.subject(detail, {
        missing: ['ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND'],
        copy: { missing },
      })
    : loadFailure.missing({ copy: { missing } })
  const gone =
    absent === null ? null : (
      <LoadFailure
        failure={absent}
        back={{ page: 'assessment-formula/list', label: m.editor_goneBack() }}
        onRetry={() => void detail.refetch()}
        retrying={detail.isFetching}
      />
    )
  const read = detail.data
  if (read !== undefined) {
    return (
      <FormulaWorkbench
        key={read.function.id}
        formula={read.function}
        versionCount={read.versionCount}
        copiedFrom={read.copiedFrom}
        // Gone while the page was already showing it - deleted from another
        // tab, or no longer the reader's. A read that fails for any other
        // reason says nothing about the formula, and the page keeps it.
        vanished={absent !== null}
        gone={gone}
        navigation={navigation}
        onNavigation={onNavigation}
      />
    )
  }
  if (gone !== null) return gone
  // the outline of both shapes in html a server drew, the stylesheet showing
  // the one the window has room for
  return (
    <>
      <AtWidth below={768}>
        <WorkbenchSkeleton narrow />
      </AtWidth>
      <AtWidth from={768}>
        <WorkbenchSkeleton narrow={false} />
      </AtWidth>
    </>
  )
}
