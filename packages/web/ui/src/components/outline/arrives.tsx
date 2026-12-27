'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'

import { useArrival } from '../../hooks/use-arrival.ts'

/**
 * Some lines that take the place of their outline: the grey turns into the
 * words it stood for. Put where the outline was, and not round the whole part,
 * whose name has been there all along.
 */
export function Arrives({ children }: { children: ReactNode }) {
  return <div {...stylex.props(useArrival())}>{children}</div>
}
