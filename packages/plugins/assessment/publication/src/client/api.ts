import { Api } from '@qualy/api-kit/local'
import type { ApiResult, ClientOf } from '@qualy/web-runtime/api'
import { publicationApiGroup } from '../api.ts'

// this plugin's typed client surface: exactly the group its screens call
export const publicationApi = Api.local(publicationApiGroup)

type Endpoint = keyof ClientOf<typeof publicationApi>['assessmentPublication']
type Answer<Name extends Endpoint> = ApiResult<typeof publicationApi, 'assessmentPublication', Name>

export type PublicationSummary = Answer<'listPublications'>['items'][number]
export type PublicationDetail = Answer<'getPublication'>['publication']
export type PublicationStage = Answer<'getPublication'>['stages'][number]
export type PublicationShown = Answer<'getMyPublication'>
export type PublicationAudience = PublicationDetail['audience']
export type PublicationTiming = PublicationDetail['timing']
export type PublicationRound = PublicationDetail['round']
export type PublicationDifference = Answer<'listPublicationDifferences'>['items'][number]
export type PublicationEvent = Answer<'listPublicationEvents'>['items'][number]
export type AccountRow = Answer<'listPublicationAccounts'>['items'][number]
export type PersonRow = Answer<'listPublicationPeople'>['items'][number]
export type Rank = NonNullable<AccountRow['rank']>
