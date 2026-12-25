/** the people somebody chose: whole units, less a few, and people one by one */
export interface ChosenPeople {
  readonly units?:
    | readonly {
        readonly unitId: string
        /** with everybody below it, and not only whoever stands at it itself */
        readonly whole: boolean
      }[]
    | undefined
  readonly except?: readonly string[] | undefined
  readonly people?: readonly string[] | undefined
}
