import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { INITIAL, type StateStack } from 'shiki/textmate'
import type { languages } from 'monaco-editor/editor'
import type { FormulaLanguageClient } from '../language/index.ts'

// A language's words told apart in the editor, by the grammar its plugin
// brings: the same one a source is coloured by where it is only read.

/** a line that takes longer is left as far as it got */
const LINE_WITHIN_MS = 200

/** what a TextMate scope is to Monaco's themes, the more particular ones first */
const CLASSES: readonly (readonly [scope: string, token: string])[] = [
  ['comment', 'comment'],
  ['meta.embedded', ''],
  ['string', 'string'],
  ['constant.character', 'string'],
  ['constant.numeric', 'number'],
  ['constant.language', 'keyword'],
  ['keyword.operator', 'delimiter'],
  ['storage.type.function.arrow', 'delimiter'],
  ['keyword', 'keyword'],
  ['storage', 'keyword'],
  ['variable.language', 'keyword'],
  ['entity.name.type', 'type'],
  ['entity.name.class', 'type'],
  ['support.type', 'type'],
  ['support.class', 'type'],
  ['punctuation', 'delimiter'],
]

/** the innermost scope that means something decides */
export const tokenClass = (scopes: readonly string[]): string => {
  for (const scope of scopes.toReversed()) {
    const known = CLASSES.find(([prefix]) => scope === prefix || scope.startsWith(`${prefix}.`))
    if (known !== undefined) return known[1]
  }
  return ''
}

class LineState implements languages.IState {
  readonly stack: StateStack
  constructor(stack: StateStack) {
    this.stack = stack
  }
  clone(): LineState {
    return new LineState(this.stack)
  }
  equals(other: languages.IState): boolean {
    return other instanceof LineState && other.stack.equals(this.stack)
  }
}

export const colouringOf = async (
  client: FormulaLanguageClient,
): Promise<languages.TokensProvider> => {
  const grammar = await client.grammar()
  const shiki = await createHighlighterCore({
    langs: [grammar],
    themes: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  })
  const known = shiki.getLanguage(grammar.name)
  return {
    getInitialState: () => new LineState(INITIAL),
    tokenize: (line, state) => {
      const read = known.tokenizeLine(line, (state as LineState).stack, LINE_WITHIN_MS)
      return {
        endState: new LineState(read.ruleStack),
        tokens: read.tokens.map(({ startIndex, scopes }) => ({
          startIndex,
          scopes: tokenClass(scopes),
        })),
      }
    },
  }
}
