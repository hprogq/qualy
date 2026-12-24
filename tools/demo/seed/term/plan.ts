import type { Term } from '../../rules.ts'
import { cst } from '../context.ts'
import type { Stage } from '../stages.ts'

// The terms the story goes through, and when each of them happens.

export interface TermPlan {
  readonly term: Term
  /**
   * The school's own name for the term's batch: its academic year and term,
   * the grade it covers, and what the school calls the exercise - 测评 until
   * 2025-2026, 考核 from then on, so a renamed programme shows in the list.
   */
  readonly name: string
  readonly material: { readonly start: string; readonly end: string }
  /** the day filing opens, Beijing time */
  readonly day: string
  /** appeals this term had, from the real counts, scaled to the cohort */
  readonly appeals: number
  /** students who took leave during the term */
  readonly onLeave: number
}

export const TERM_PLANS: readonly TermPlan[] = [
  {
    term: '23-24-1',
    name: '2023-2024-1 软件学院 2023 级本科生综合素质测评',
    material: { start: '2023-09-01', end: '2024-03-01' },
    day: '2024-03-01',
    appeals: 36,
    onLeave: 6,
  },
  {
    term: '23-24-2',
    name: '2023-2024-2 软件学院 2023 级本科生综合素质测评',
    material: { start: '2024-03-01', end: '2024-09-01' },
    day: '2024-09-02',
    appeals: 106,
    onLeave: 3,
  },
  {
    term: '24-25-1',
    name: '2024-2025-1 软件学院 2023 级本科生综合素质测评',
    material: { start: '2024-09-01', end: '2025-03-01' },
    day: '2025-03-03',
    appeals: 80,
    onLeave: 0,
  },
  {
    term: '24-25-2',
    name: '2024-2025-2 软件学院 2023 级本科生综合素质测评',
    material: { start: '2025-03-01', end: '2025-09-01' },
    day: '2025-09-01',
    appeals: 168,
    onLeave: 0,
  },
  {
    term: '25-26-1',
    name: '2025-2026-1 软件学院 2023 级本科生综合素质考核',
    material: { start: '2025-09-01', end: '2026-03-01' },
    day: '2026-03-15',
    appeals: 154,
    onLeave: 0,
  },
  {
    term: '25-26-2',
    name: '2025-2026-2 软件学院 2023 级本科生综合素质考核',
    material: { start: '2026-03-01', end: '2026-09-01' },
    day: '2026-09-01',
    appeals: 72,
    onLeave: 0,
  },
]

/** what the batch's name calls the term's exercise */
export const exerciseOf = (plan: TermPlan) =>
  plan.name.endsWith('考核') ? '综合素质考核' : '综合素质测评'

/** a moment `days` after the plan's day, at a Beijing wall-clock time */
export const dayAt = (day: string, days: number, time: string) => {
  const base = new Date(`${day}T00:00:00+08:00`)
  const shifted = new Date(base.getTime() + days * 86_400_000)
  const ymd = new Date(shifted.getTime() + 8 * 3_600_000).toISOString().slice(0, 10)
  return cst(`${ymd}T${time}:00`)
}

/** a stage as a plan write states it */
export const specOf = (stage: Stage) => ({
  phaseKey: stage.phaseKey,
  displayName: stage.displayName,
  description: stage.description,
  permissionProfile: [...stage.permissionProfile],
})

export const ESCALATE_REASONS = ['材料真实性存疑', '认定标准存在争议', '超出当前审核范围'] as const
