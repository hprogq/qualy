import { isRecordId, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { formulaApi } from '../api.ts'
import { languageClient, useFormulaLanguage } from '../language/use-language.ts'
import { templateRead } from './reads.ts'
import * as m from '#messages'

/** one of them as it was read, and why it was not */
export const useTemplate = (versionId: string) => {
  const query = useApiQuery(formulaApi)
  const loadFailure = useLoadFailure()
  // an address that cannot name a version is not asked about
  const shaped = isRecordId(versionId)
  const read = useQuery({
    ...query.assessmentFormula.getFormulaTemplate.queryOptions(templateRead(versionId)),
    enabled: shaped,
    // another version of the same formula: this one stays until that is there
    placeholderData: (before) => before,
  })
  const template = read.data?.template
  const client = languageClient(useFormulaLanguage(template?.language ?? ''))
  const missing = { title: m.templates_goneTitle(), description: m.templates_goneHint() }
  const absent = shaped
    ? loadFailure.subject(read, {
        missing: ['ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND'],
        copy: { missing },
      })
    : loadFailure.missing({ copy: { missing } })
  return { read, template, client, absent, arriving: read.isPlaceholderData }
}
