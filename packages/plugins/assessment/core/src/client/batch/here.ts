import { createContext, use } from 'react'
import type { BatchDto } from '../phase/model.ts'

// The round a page is about, for what stands deep inside it and leads
// somewhere else in the same round.

const Here = createContext<BatchDto | null>(null)
export const BatchHere = Here.Provider

/** null outside the pages of a round */
export const useBatchHere = (): BatchDto | null => use(Here)
