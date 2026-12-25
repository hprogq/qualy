import { useState } from 'react'
import type { Stages } from './use-stages.ts'

/**
 * The plan as it stood when a question about it was asked. What the question
 * comes to is reckoned from that one and sent as made from it, so a plan that
 * moved meanwhile refuses it; and it stays under the window while that closes
 * over the plan as it has become.
 */
export const useSeen = ({ stages, shape, arranged }: Stages) =>
  useState({ stages, shape, from: arranged })[0]
