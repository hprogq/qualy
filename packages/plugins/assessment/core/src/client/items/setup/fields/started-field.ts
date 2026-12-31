import {
  blankField,
  type FieldDraft,
  type FieldType,
  nextKey,
  nextOptionKey,
} from '../../editor/draft/shape.ts'

/** a field with nothing in it yet; one to choose from begins with two options to write */
export const startedField = (type: FieldType): FieldDraft => {
  const blank = blankField(type, nextKey())
  if (type !== 'choice') return blank
  const option = () => {
    const id = nextOptionKey()
    return { id, value: id, label: '', enabled: true }
  }
  return { ...blank, options: [option(), option()] }
}
