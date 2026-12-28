import { HttpApiClient } from 'effect/http-api'
import { Api } from '@qualy/api-kit/local'
import type { ApiResult } from '@qualy/web-runtime/api'
import { basisApiGroup } from '../api.ts'

// this plugin's typed client surface: its own group only
export const basisApi = Api.local(basisApiGroup)

/** the same contract as addresses, for what a browser asks for by itself: the pictures of pages */
export const basisUrls = HttpApiClient.urlBuilder(basisApi).assessmentBasis

type Basis = 'assessmentBasis'
export type Overview = ApiResult<typeof basisApi, Basis, 'charterOverview'>
export type ListedCharter = ApiResult<typeof basisApi, Basis, 'listCharters'>['items'][number]
export type ImportedCharter = ApiResult<
  typeof basisApi,
  Basis,
  'listCharterImports'
>['items'][number]
export type Charter = ApiResult<typeof basisApi, Basis, 'getCharter'>
export type Edition = Charter['editions'][number]
export type Content = ApiResult<typeof basisApi, Basis, 'getCharterContent'>
export type Clause = Content['clauses'][number]
export type Doubt = Content['doubts'][number]
export type LeftOut = Content['dropped'][number]
export type PageOfPaper = ApiResult<typeof basisApi, Basis, 'getCharterPages'>['pages'][number]
export type PaperLine = PageOfPaper['lines'][number]
export type ComparedClause = ApiResult<
  typeof basisApi,
  Basis,
  'compareCharterEditions'
>['changes'][number]
export type CharterUse = ApiResult<typeof basisApi, Basis, 'listCharterUses'>['uses'][number]
export type LibraryUnit = ApiResult<typeof basisApi, Basis, 'listCharterUnits'>['units'][number]
