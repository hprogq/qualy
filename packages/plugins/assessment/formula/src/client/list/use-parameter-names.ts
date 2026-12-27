import { displayTitle, inputOrder } from '@qualy/value-schema'
import { useList, useLocale } from '@qualy/web-i18n'
import type { ListedFormula } from '../../api.ts'
import * as m from '#messages'

/** what a formula has to be told, by what people call it */
export const useParameterNames = () => {
  const locale = useLocale()
  const list = useList()
  return ({ parameters }: Pick<ListedFormula, 'parameters'>) => {
    const names = inputOrder(parameters).map((name) =>
      displayTitle(parameters.properties[name]!, name, locale),
    )
    return {
      count: names.length,
      words: names.length === 0 ? m.list_noParameters() : list(names),
    }
  }
}
