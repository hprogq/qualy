import { monaco } from './monaco-setup.ts'

const kinds = monaco.languages.CompletionItemKind

/** by the numbers the language server protocol has for them, which count from 1 */
const KINDS = [
  kinds.Text,
  kinds.Method,
  kinds.Function,
  kinds.Constructor,
  kinds.Field,
  kinds.Variable,
  kinds.Class,
  kinds.Interface,
  kinds.Module,
  kinds.Property,
  kinds.Unit,
  kinds.Value,
  kinds.Enum,
  kinds.Keyword,
  kinds.Snippet,
  kinds.Color,
  kinds.File,
  kinds.Reference,
  kinds.Folder,
  kinds.EnumMember,
  kinds.Constant,
  kinds.Struct,
  kinds.Event,
  kinds.Operator,
  kinds.TypeParameter,
] as const

/** one nobody knows is drawn as plain text rather than guessed */
export const completionKindOf = (kind: number): monaco.languages.CompletionItemKind =>
  KINDS[kind - 1] ?? kinds.Text
