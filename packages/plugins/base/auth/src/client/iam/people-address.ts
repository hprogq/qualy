// The list of people narrowed to some of them, as its address says it: what a
// page about something else leads to when it names how many there are.

export interface PeopleWho {
  /** of these kinds */
  readonly type?: string
  /** standing at a unit of this kind */
  readonly kind?: string
  /** whose account stands so */
  readonly state?: 'active' | 'never' | 'shut' | 'disabled'
}

export const peopleWho = (who: PeopleWho): Readonly<Record<string, string>> => ({
  f: JSON.stringify(Object.fromEntries(Object.entries(who).map(([key, one]) => [key, [one]]))),
})
