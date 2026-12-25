import { usePageQueryUpdate } from '@qualy/web-runtime'
import type { DeskView } from './reads.ts'

/** leaves behind whatever the page was narrowed to: it was of another list */
const elsewhere = (view: DeskView, itemId: string | null = null) => ({
  view: view === 'waiting' ? '' : view,
  item: itemId ?? '',
  ...{ q: '', f: '', sort: '', unit: '', page: '', cols: '' },
  ...{ act: '', about: '', when: '' },
})

/** goes to another of the page's lists, or to one question's claims */
export const useDeskGo = () => {
  const update = usePageQueryUpdate()
  return (view: DeskView, itemId: string | null = null, more: Record<string, string> = {}) =>
    update({ ...elsewhere(view, itemId), ...more })
}
