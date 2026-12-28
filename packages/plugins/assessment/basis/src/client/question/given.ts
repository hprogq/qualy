/** what each of the rows is about */
export interface Given {
  readonly batchId: string
  readonly item: { readonly id: string; readonly title: string }
  readonly editable: boolean
  /** a model may be asked about it */
  readonly assisted: boolean
}
