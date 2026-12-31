export { Failure } from './feedback/failure.tsx'
export { ProblemReference } from './feedback/ProblemReference.tsx'
export { ProblemOf, RequestOfDocument } from './feedback/Problem.tsx'
export { useProblemNumber } from './feedback/problem-number.ts'
export {
  LoadFailure,
  useLoadFailure,
  type LoadFailureOptions,
  type LoadFailureWayBack,
  type LoadFailureWords,
} from './feedback/load-failure.tsx'
export { isRecordId, loadFailureKind, subjectFailureKind } from './feedback/failure-kind.ts'
export {
  buildPageHref,
  sessionDestinationHref,
  type PageHrefOptions,
  type SessionDestination,
} from './routing/pages.ts'
export {
  emptyComponentRegistry,
  resolveSurface,
  type ComponentRegistry,
  type RegisteredComponent,
} from './surfaces/registry.ts'
export {
  PluginComponent,
  PluginComponentBoundary,
  type PluginComponentProps,
} from './surfaces/component-boundary.tsx'
export { cursorPages, numberedPages } from './data/api-query.ts'
export { newId } from './data/new-id.ts'
// a sign-in opened by a session's recovery, and how it says it is done
export {
  announceSignedIn,
  listenForWaitingPage,
  SESSION_RESUME_PARAM,
} from './session/session-recovery.ts'
export {
  LIVE_GRACE_MS,
  LiveChannels,
  liveBackoffMs,
  type LiveChannelsOptions,
  type LiveChannelState,
  type LiveHolder,
  type LiveTiming,
} from './live/live-channel.ts'
export { useLiveChannel } from './live/live-channel-context.tsx'
export { ObjectLink, PageLink } from './routing/links.tsx'
export { type BackLink, useBackTo, useWayBack } from './routing/way-back.tsx'
export { usePendingNavigation, type PendingNavigation } from './routing/navigation.tsx'
export { NavigationProgressScope, useNavigationProgress } from './routing/navigation-progress.tsx'
export { LinkIntent } from './routing/link-intent.tsx'
export { usePagesAhead } from './routing/use-pages-ahead.ts'
export { ThemeProvider, useTheme, type ThemeChoice } from './theme.tsx'
export { useHydrating } from './document/hydrating.ts'
export { DocumentNow, useDocumentNow, useDocumentZone } from './document/document-now.tsx'

export {
  RuntimeContext,
  useDocumentContext,
  useManifest,
  useManifestPage,
  usePageAvailable,
  usePageHref,
  useRuntime,
  type ClientProvider,
  type Manifest,
  type Runtime,
} from './runtime-context.tsx'

export {
  WorkspaceCapabilityScope,
  useWorkspaceCapabilities,
  usePublishWorkspaceCapabilities,
  type WorkspaceCapabilities,
} from './document/workspace-capabilities.tsx'
export {
  SCREEN_FOOT,
  ScreenFoot,
  ScreenFootScope,
  useScreenFootClaimed,
  useClaimScreenFoot,
  type ScreenFootAt,
} from './document/screen-foot.tsx'
export { ScreenFill } from './document/screen-fill.tsx'
export { SubjectAbsence, SubjectScope, useSubjectAbsenceSeat } from './document/subject.tsx'
export {
  DataRouterLeaveGuard,
  useLeaveGuard,
  useUnguardedMove,
  useUnsaved,
  type LeaveGuardOptions,
} from './routing/leave-guard.tsx'
export { useHeldDraft, useSheetDrafts, type HoldDraft } from './document/sheet-drafts.ts'
export { PageTitleScope, usePageTitle, usePageTitleClaim } from './document/page-title.tsx'
export { RouteMetadata } from './document/route-metadata.tsx'
export { RuntimeProvider, type RuntimeProviderProps } from './runtime-provider.tsx'
export { useSessionTransition, useManifestRefresh } from './session/session-transition.ts'
export {
  useApi,
  useApiQuery,
  useRunApi,
  useApiMutation,
  useHandlePlatformFailure,
  type ApiMutationOptions,
  type PlatformFailureOptions,
} from './data/api-hooks.ts'
export {
  useLeadOn,
  useObjectVisit,
  useOpenObject,
  useOpenPage,
  usePageNavigate,
  usePageQueryState,
  usePageQueryUpdate,
  usePageRouteParams,
} from './routing/page-hooks.ts'
export type { OpenObject, OpenPage } from './routing/open-page.ts'
export type { OpenPlace } from './routing/pages.ts'
export { PluginSurface, UiSlot, useSlotOffered, useUiCollection } from './surfaces/surfaces.tsx'
export { useSlotsAhead } from './surfaces/slots-ahead.ts'
export { useReadAhead } from './data/read-ahead.ts'

export { prepareDocumentEntrance } from './document/entrance.ts'
export * from './document/assistant.ts'
