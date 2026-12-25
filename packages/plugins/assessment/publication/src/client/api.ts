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
export type PublicationAudience = PublicationDetail['audience']
export type PublicationTiming = PublicationDetail['timing']
export type PublicationEvent = Answer<'listPublicationEvents'>['items'][number]
export type PublicationLevel = PublicationDetail['levels'][number]
export type PublicationResults = Answer<'getPublicationResults'>
export type PublicationUnit = Answer<'listPublicationUnits'>['units'][number]
export type PublicationAccounts = Answer<'listPublicationAccounts'>
export type PublicationChecks = Answer<'getPublicationChecks'>
export type PublicationSince = Answer<'getPublicationSince'>
export type ComparedRow = Answer<'listPublicationDifferences'>['items'][number]

/** a publication as one of the people in it has it before them */
export type Seen = Answer<'getMyPublication'>
export type SeenMine = NonNullable<Seen['mine']>
export type SeenList = NonNullable<Seen['list']>
export type SeenPlace = SeenMine['places'][number]
export type SeenStanding = Answer<'getMyStanding'>
export type SeenPeople = Answer<'listPublicationPeople'>
export type SeenPerson = SeenPeople['items'][number]
export type OwnPublications = Answer<'listMyPublications'>
export type OwnPublication = OwnPublications['publications'][number]
