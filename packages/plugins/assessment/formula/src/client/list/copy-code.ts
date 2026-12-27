import { toast } from '@qualy/ui/toast'
import * as m from '#messages'

export const copyCode = (source: string): void => {
  void navigator.clipboard
    ?.writeText(source)
    .then(() => toast.success(m.release_copied()))
    .catch(() => toast.error(m.release_copyFailed()))
}
