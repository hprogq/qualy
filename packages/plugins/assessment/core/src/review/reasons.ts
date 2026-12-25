// The reasons a reviewer picks from, and how each is told from the others.
//
// A reason has an identity of its own (§32.122 ①). Its words are what a
// person reads; the identity is what the system goes by - to count how often
// a claim was refused for being filed twice, or to put the right reason
// behind a key that says so. Told apart by their words, either stopped being
// possible the moment somebody rephrased one.
//
// Three kinds. The presets are the product's: their words are fixed and they
// can only be switched off. What an administrator adds is theirs to rephrase
// and take away until somebody has used it, and only to switch off after
// that. And the system has reasons of its own, which nobody picks.
//
// The words are business data in the product's operating language, stored on
// the batch the way its name is, and copied again onto every review event
// that uses them: nothing done here rewrites what a reviewer already said.

export const REASON_ACTS = ['reject', 'escalate'] as const
export type ReasonAct = (typeof REASON_ACTS)[number]

/** a reason as an event keeps it: what it is, and what it was called then */
export interface PickedReason {
  readonly id: string
  readonly label: string
}

export interface ReviewReason extends PickedReason {
  readonly kind: 'preset' | 'custom'
  /** whether a reviewer is offered it */
  readonly enabled: boolean
}

export interface ReviewReasons {
  readonly reject: readonly ReviewReason[]
  readonly escalate: readonly ReviewReason[]
}

const preset = (id: string, label: string): ReviewReason => ({
  id,
  kind: 'preset',
  label,
  enabled: true,
})

/**
 * What a fresh batch starts with.
 *
 * Both lists end in an open reason on purpose: a decision takes no reason
 * outside the lists, and a list without a way out corners the reviewer whose
 * case none of the presets fit. It is the one preset that cannot be switched
 * off.
 */
export const PRESET_REASONS: ReviewReasons = {
  reject: [
    preset('incomplete', '申报信息不完整'),
    preset('illegible', '证明材料无法清晰辨识'),
    preset('mismatch', '申报内容与证明材料不一致'),
    preset('insufficient', '现有材料不足以支持申报内容'),
    preset('unqualified', '不符合本项认定条件'),
    preset('out-of-range', '相关时间不在有效范围内'),
    preset('duplicate', '与已有申报重复'),
    preset('other', '其他原因'),
  ],
  escalate: [
    preset('authenticity', '材料真实性存疑'),
    preset('disputed', '认定标准存在争议'),
    preset('beyond-scope', '超出当前审核范围'),
    preset('escalate-other', '其他原因'),
  ],
}

/** the open reasons, one per act, which are always on offer */
const ALWAYS_ON: ReadonlySet<string> = new Set(['other', 'escalate-other'])

export const alwaysOffered = (reasonId: string): boolean => ALWAYS_ON.has(reasonId)

/**
 * What the system refuses a claim for on its own (§32.120 ③): the time given
 * to answer or to revise ran out. Recorded, counted and shown like any other
 * reason, and never offered to anybody.
 */
export const OVERDUE_REASON: PickedReason = { id: 'overdue', label: '逾期未处理' }

/** how many one act may have, and how long the words of one may be */
export const MAX_REASONS = 30
export const REASON_MOST = 100

/** a reason's words as they are stored and compared: trimmed, with single spaces */
export const reasonWords = (typed: string): string => typed.trim().replace(/\s+/gu, ' ')

const readOne = (value: unknown): ReviewReason | null => {
  if (typeof value !== 'object' || value === null) return null
  const { id, kind, label, enabled } = value as Record<string, unknown>
  if (typeof id !== 'string' || typeof label !== 'string') return null
  return { id, kind: kind === 'custom' ? 'custom' : 'preset', label, enabled: enabled !== false }
}

/** the configured lists, read defensively off the jsonb */
export const readReasons = (value: unknown): ReviewReasons => {
  const record = (value ?? {}) as Record<string, unknown>
  const read = (list: unknown): readonly ReviewReason[] =>
    Array.isArray(list)
      ? list.flatMap((one) => {
          const reason = readOne(one)
          return reason === null ? [] : [reason]
        })
      : []
  return { reject: read(record['reject']), escalate: read(record['escalate']) }
}

/** what a reviewer may pick from for one act */
export const offeredReasons = (reasons: ReviewReasons, act: ReasonAct): readonly PickedReason[] =>
  reasons[act]
    .filter((reason) => reason.enabled)
    .map((reason) => ({ id: reason.id, label: reason.label }))
