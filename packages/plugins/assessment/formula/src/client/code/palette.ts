// The colours of a source, wherever it is drawn: the ones an editor for code
// wears everywhere, so that a formula reads like any other code. The editor
// takes them as they are (`./monaco-setup.ts`), a source that is only read as
// one CSS colour for either scheme (`./source-highlight.worker.ts`).

export type InkOf =
  | 'text'
  | 'comment'
  | 'string'
  | 'escape'
  | 'number'
  | 'keyword'
  | 'control'
  | 'function'
  | 'type'
  | 'variable'

/** hex without its sign, light and dark */
export const PALETTE: Readonly<Record<InkOf, readonly [light: string, dark: string]>> = {
  text: ['3b3a38', 'd4d2d0'],
  comment: ['008000', '6a9955'],
  string: ['a31515', 'ce9178'],
  escape: ['b5530a', 'd7ba7d'],
  number: ['098658', 'b5cea8'],
  keyword: ['0000ff', '569cd6'],
  control: ['af00db', 'c586c0'],
  function: ['795e26', 'dcdcaa'],
  type: ['267f99', '4ec9b0'],
  variable: ['001080', '9cdcfe'],
}

/**
 * What a TextMate scope is drawn as. Of the scopes a word has the innermost
 * one that is known decides, and of what is known of it the longest name.
 */
export const INKS: readonly (readonly [scope: string, ink: InkOf])[] = [
  ['comment', 'comment'],
  ['punctuation.definition.comment', 'comment'],
  ['string', 'string'],
  ['punctuation.definition.string', 'string'],
  ['constant.character', 'string'],
  ['constant.character.escape', 'escape'],
  ['constant.numeric', 'number'],
  ['constant.language', 'keyword'],
  ['keyword', 'keyword'],
  ['keyword.control', 'control'],
  // what holds the words together is no word itself
  ['keyword.operator', 'text'],
  ['storage.type.function.arrow', 'text'],
  ['punctuation', 'text'],
  // what a text has put into it is code again
  ['meta.embedded', 'text'],
  ['storage', 'keyword'],
  ['variable.language', 'keyword'],
  ['variable', 'variable'],
  ['entity.name.function', 'function'],
  ['support.function', 'function'],
  ['entity.name.type', 'type'],
  ['entity.name.class', 'type'],
  ['support.type', 'type'],
  ['support.class', 'type'],
]
