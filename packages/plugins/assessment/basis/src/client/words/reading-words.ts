import * as m from '#messages'

// Why a file could not be read, and what to do about it, by the code the
// server gives.

/** the newer kind of an old file of Office, by the ending of its name */
const NEWER: Readonly<Record<string, string>> = { doc: '.docx', xls: '.xlsx', ppt: '.pptx' }

export const unreadableWords = (reason: string | null, fileName: string): string => {
  if (reason === null) return m.unreadable_broken()
  if (reason === 'too-long') return m.unreadable_tooLong()
  if (reason === 'gone') return m.unreadable_gone()
  if (reason === 'kind:old-office') {
    const ending = /\.([^.]+)$/u.exec(fileName)?.[1]?.toLowerCase() ?? ''
    return m.unreadable_oldOffice({ ending: NEWER[ending] ?? '.docx' })
  }
  if (reason.startsWith('kind:')) return m.unreadable_kind()
  if (reason.startsWith('gave-up')) return m.unreadable_gaveUp()
  return m.unreadable_broken()
}

export const lockedWords = (reason: string | null): string => {
  switch (reason) {
    case 'wrong-password':
      return m.locked_wrong()
    case 'office':
      return m.locked_office()
    default:
      return m.locked_says()
  }
}
