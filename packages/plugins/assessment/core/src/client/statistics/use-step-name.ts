import { useList } from '@qualy/web-i18n'
import type { StepDto } from './dto.ts'

/** what a step is called: the name it was given, or whom it asks */
export const useStepName = () => {
  const listed = useList()
  return ({ label, roleNames }: Pick<StepDto, 'label' | 'roleNames'>) => label ?? listed(roleNames)
}
