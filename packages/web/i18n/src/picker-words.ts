import * as commonMessages from '#messages'

/**
 * The words a generated form's pickers need.
 *
 * A form built from a schema renders structure and takes its copy from
 * whoever mounts it, and every caller wants the same few: what a picker
 * says while nothing is chosen, the press that empties it, the calendar's
 * two caption names, and the keys that unfold a long note. They already live in the common catalog, so
 * this reads them once rather than every screen writing the same object -
 * and it lives here rather than beside the form, which is held to a
 * three-dependency diet it cannot spend on i18n.
 */
export function usePickerWords(): {
  readonly unanswered: string
  readonly clear: string
  readonly month: string
  readonly year: string
  readonly yes: string
  readonly no: string
  readonly more: string
  readonly less: string
} {
  return {
    unanswered: commonMessages.state_unanswered(),
    clear: commonMessages.action_clear(),
    month: commonMessages.calendar_month(),
    year: commonMessages.calendar_year(),
    // the two blocks of a yes-or-no field, neither pressed until answered
    yes: commonMessages.answer_yes(),
    no: commonMessages.answer_no(),
    // a note under a field that is longer than a few lines
    more: commonMessages.action_unfold(),
    less: commonMessages.action_fold(),
  }
}
