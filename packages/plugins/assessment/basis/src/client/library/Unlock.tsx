import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import * as m from '#messages'

const styles = stylex.create({
  unlock: { display: 'contents' },
  secret: {
    width: { default: 190, [breakpoints.phone]: 'auto' },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
  },
})

/** asks for what a file opens with */
export function Unlock({
  busy,
  onUnlock,
}: {
  readonly busy: boolean
  readonly onUnlock: (password: string) => void
}) {
  const [password, setPassword] = useState('')
  return (
    <form
      {...stylex.props(styles.unlock)}
      onSubmit={(event) => {
        event.preventDefault()
        if (password !== '' && !busy) onUnlock(password)
      }}
    >
      <Input
        type="password"
        autoComplete="off"
        aria-label={m.locked_password()}
        placeholder={m.locked_passwordPlaceholder()}
        value={password}
        maxLength={255}
        onChange={(event) => setPassword(event.target.value)}
        className={stylex.props(styles.secret).className}
      />
      <Button type="submit" variant="outline" disabled={password === '' || busy}>
        {m.locked_go()}
      </Button>
    </form>
  )
}
