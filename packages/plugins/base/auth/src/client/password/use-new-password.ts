import { useState } from 'react'
import type { SecretChecks } from '@qualy/auth-contract/login'
import { usePasswordChecks, type PasswordChecks } from './checks.ts'

// A new password being typed twice, and whether it may be sent as it stands.

/** what a password here has to be, as the sign-in page is told */
export type PasswordRule = { readonly minLength: number; readonly maxLength: number } | null

export interface NewPassword {
  readonly password: string
  readonly checks: PasswordChecks
  readonly rule: PasswordRule
  readonly again: string
  readonly mismatch: boolean
  /** what does not hold is said in red once a press found it, for as long as it does not */
  readonly refused: boolean
  readonly type: (next: string) => void
  readonly repeat: (next: string) => void
  readonly refuse: () => void
  /** whether it may be sent; what keeps it is said at the fields */
  readonly ready: () => boolean
}

/** `scope` names whose password it is; `assess` asks the server about one (checks.ts) */
export function useNewPassword({
  rule,
  scope,
  assess,
}: {
  rule: PasswordRule
  scope: readonly unknown[]
  assess: (password: string) => Promise<SecretChecks>
}): NewPassword {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const [refused, setRefused] = useState(false)
  const checks = usePasswordChecks({
    password,
    min: rule?.minLength ?? 0,
    max: rule?.maxLength ?? Number.POSITIVE_INFINITY,
    scope,
    assess,
  })
  return {
    password,
    checks,
    rule,
    again,
    mismatch,
    refused,
    type: (next) => {
      setPassword(next)
      setMismatch(false)
    },
    repeat: (next) => {
      setAgain(next)
      setMismatch(false)
    },
    refuse: () => setRefused(true),
    ready: () => {
      if (!checks.passable) {
        setRefused(true)
        return false
      }
      setMismatch(password !== again)
      return password === again
    },
  }
}
