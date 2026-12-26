import type { Message } from '@qualy/i18n-contract'
import type { BATCH_STAFF_CODES } from '../../permission-codes.ts'
import type {
  ActGroup,
  ChangeKind,
  ChangeState,
  DutyStanding,
  Lasting,
  MarkKind,
  StaffState,
  StaffTab,
  TemporaryState,
} from './reads.ts'
import type { ActDto } from './dto.ts'
import * as m from '#messages'

// What the page of a round's staff calls things. Each list is keyed by the
// kinds themselves: one more of them without a word here stops compiling.

export type StaffCode = (typeof BATCH_STAFF_CODES)[number]

const NAMES: Record<StaffCode, Message> = {
  'assessment.review.process': m.permission_reviewProcess,
  'assessment.entry.record': m.permission_entryRecord,
  'assessment.review.reopen': m.permission_reviewReopen,
  'assessment.entry.redetermine': m.permission_entryRedetermine,
  'assessment.entry.read-all': m.permission_entryReadAll,
  'assessment.review.track': m.permission_reviewTrack,
  'assessment.statistics.view': m.permission_statisticsView,
}
/** as the head of a narrow column, which breaks at the space in it */
const COLUMNS: Record<StaffCode, Message> = {
  'assessment.review.process': m.access_columnReview,
  'assessment.entry.record': m.access_columnRecord,
  'assessment.review.reopen': m.access_columnReopen,
  'assessment.entry.redetermine': m.access_columnRedetermine,
  'assessment.entry.read-all': m.access_columnReadAll,
  'assessment.review.track': m.access_columnTrack,
  'assessment.statistics.view': m.access_columnStatistics,
}

/** what somebody does in a round, and what they only look at */
export const CODE_GROUPS: readonly {
  readonly key: 'doing' | 'seeing'
  readonly name: Message
  readonly codes: readonly StaffCode[]
}[] = [
  {
    key: 'doing',
    name: m.access_groupDoing,
    codes: [
      'assessment.review.process',
      'assessment.entry.record',
      'assessment.review.reopen',
      'assessment.entry.redetermine',
    ],
  },
  {
    key: 'seeing',
    name: m.access_groupSeeing,
    codes: ['assessment.entry.read-all', 'assessment.review.track', 'assessment.statistics.view'],
  },
]
/** every one of them, in the order they stand in on the page */
export const CODES: readonly StaffCode[] = CODE_GROUPS.flatMap(({ codes }) => codes)

const isKnown = (code: string): code is StaffCode => Object.hasOwn(NAMES, code)
export const codeName = (code: string): string => (isKnown(code) ? NAMES[code]() : code)
export const codeColumn = (code: StaffCode): string => COLUMNS[code]()
/** some of them by name, in the page's order */
export const codeNames = (codes: readonly string[]): readonly string[] =>
  CODES.filter((code) => codes.includes(code)).map(codeName)

export const TAB_WORD: Record<StaffTab, Message> = {
  people: m.access_tabPeople,
  changes: m.access_tabChanges,
  temporary: m.access_tabTemporary,
  duties: m.access_tabDuties,
  acts: m.access_tabActs,
}

export const MARK_WORD: Record<MarkKind, Message> = {
  held: m.access_markOrganization,
  temporary: m.access_markTemporary,
  offered: m.access_markOffered,
  refused: m.access_markRefused,
  off: m.access_markOff,
  lost: m.access_kindRevoked,
}
export const STATE_WORD: Record<StaffState, Message> = {
  offered: m.access_markOffered,
  off: m.access_markOff,
  temporary: m.access_markTemporary,
  refused: m.access_markRefused,
  same: m.access_stateSame,
}
export const LASTING_WORD: Record<Lasting, Message> = {
  near: m.access_lastingNear,
  later: m.access_lastingLater,
  open: m.access_open,
}
export const KIND_WORD: Record<ChangeKind, Message> = {
  granted: m.access_kindGranted,
  widened: m.access_kindWidened,
  narrowed: m.access_kindNarrowed,
  revoked: m.access_kindRevoked,
  expired: m.access_kindExpired,
}
export const isLoss = (kind: ChangeKind): boolean => kind !== 'granted' && kind !== 'widened'
export const MADE_WORD: Record<ChangeState, Message> = {
  pending: m.access_madePending,
  refused: m.access_markRefused,
  accepted: m.access_madeAccepted,
  read: m.access_madeRead,
}
export const TEMPORARY_WORD: Record<TemporaryState, Message> = {
  near: m.access_temporaryNear,
  standing: m.access_temporaryStanding,
  over: m.access_temporaryOver,
}
export const DUTY_WORD: Record<DutyStanding, Message> = {
  vacant: m.access_dutyVacant,
  ending: m.access_dutyEnding,
  single: m.access_dutySingle,
  staffed: m.access_dutyStaffed,
}
export const GROUP_WORD: Record<ActGroup, Message> = {
  organization: m.access_tabChanges,
  temporary: m.access_tabTemporary,
  turned: m.access_groupTurned,
}
export const ACT_WORD: Record<ActDto['kind'], Message> = {
  'taken-on': m.access_actTakenOn,
  accepted: m.access_actAccepted,
  refused: m.access_actRefused,
  reopened: m.access_actReopened,
  appointed: m.access_actAppointed,
  extended: m.access_actExtended,
  dismissed: m.access_actDismissed,
  'handed-over': m.access_actHandedOver,
  off: m.access_actOff,
  on: m.access_actOn,
  ended: m.access_actEnded,
  revoked: m.access_actRevoked,
  expired: m.access_actExpired,
  narrowed: m.access_actNarrowed,
}

/** a unit by its name, where the reader may know it (§32.94) */
export const unitWord = ({
  unitId,
  unitName,
}: {
  readonly unitId: string | null
  readonly unitName: string | null
}): string => (unitId === null ? m.access_everywhere() : (unitName ?? m.access_unitUnnamed()))
