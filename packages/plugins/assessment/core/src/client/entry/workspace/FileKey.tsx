import { PlusIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import * as m from '#messages'
import type { Filing } from './model.ts'

/**
 * The key that starts a claim. Only where the round allows one: while a
 * stage has shut filing, the question says why where the next claim would
 * start, and a greyed key beside the title would only say "not now".
 */
export function FileKey({
  filing,
  busy,
  size = 'default',
  onPress,
}: {
  filing: Filing
  busy: boolean
  size?: 'default' | 'lg'
  onPress: () => void
}) {
  return (
    <Button
      data-testid="file-claim"
      data-gate={filing.gate}
      size={size}
      disabled={busy}
      onClick={onPress}
    >
      <PlusIcon aria-hidden />
      {(filing.declared ? m.entry_declare : m.entry_new)()}
    </Button>
  )
}
