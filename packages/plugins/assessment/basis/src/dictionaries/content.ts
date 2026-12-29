import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { defineReadContext } from '@qualy/plugin-storage/content'

// The files a dictionary was made of and what their pages look like, for
// whoever keeps it: they may say more than its rows do.

const dictionary = Schema.Struct({ dictionaryId: uuidInput })
declare module '@qualy/plugin-storage/content' {
  interface ReadContextTypes {
    readonly 'assessment-basis/dictionary-files': typeof dictionary.Type
  }
}
export const DictionaryFiles = defineReadContext('assessment-basis/dictionary-files', dictionary)
