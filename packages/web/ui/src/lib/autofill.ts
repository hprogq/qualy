/**
 * What a field says that does not ask for something of the reader's own.
 *
 * Nearly all of the product's fields are about others, or about nobody: the name
 * of a user being added, of an item, of a stage. A browser offers what its reader
 * once typed of themselves there, and a password manager, which goes by the words
 * beside a field, offers to fill in who they are. Only a field that says which of
 * theirs it asks for (`autoComplete`) is left to them.
 */
export const noAutofill = {
  autoComplete: 'off',
  'data-1p-ignore': '',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
} as const
