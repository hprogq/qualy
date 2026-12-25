import * as m from '#messages'

// The parts of a round's settings, as the page's address names them.

export const SECTIONS = ['basics', 'terms', 'reject', 'escalate', 'state', 'changes'] as const
export type SettingsSection = (typeof SECTIONS)[number]

/** the part an address asks for; null for none, which at a desk is the first */
export const sectionNamed = (asked: string): SettingsSection | null =>
  SECTIONS.find((section) => section === asked) ?? null

const TITLES: Readonly<Record<SettingsSection, () => string>> = {
  basics: m.settings_basics,
  terms: m.settings_terms,
  reject: m.settings_rejectReasons,
  escalate: m.settings_escalateReasons,
  state: m.settings_lifecycle,
  changes: m.settings_changes,
}

export const sectionTitle = (section: SettingsSection): string => TITLES[section]()
