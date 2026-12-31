import { Schema as S } from 'effect'
import { Current } from './view.ts'

// What is heard of a turn while it runs (docs/architecture/assistant.md, 5):
// the words of its reply as they are written, and what it is at. A page is
// told over a live channel (@qualy/api-kit/live-socket) that is there for as
// long as the turn is.
//
// It is only there to be followed. What a turn leaves in the conversation is
// read over HTTP as ever, and `changed` says when: all that comes after it is
// told against what that read has, so it has to be read first.

export const WORDS_SUBPROTOCOL = 'qualy.words.1'

export const Heard = S.Union([
  /** all there is by now, which every connection begins with */
  S.Struct({
    kind: S.Literal('sync'),
    /** how far the conversation is written down that this is told against */
    revision: S.Int,
    writing: S.NullOr(S.String),
    current: S.NullOr(Current),
  }),
  /** more of the reply, from this letter on; from the first of them, it is another one */
  S.Struct({ kind: S.Literal('words'), at: S.Int, text: S.String }),
  /** it is at something else now, or at nothing */
  S.Struct({ kind: S.Literal('step'), current: S.NullOr(Current) }),
  /** more of the text it writes there, from this letter on */
  S.Struct({ kind: S.Literal('text'), at: S.Int, text: S.String }),
  /** some of it was written down */
  S.Struct({ kind: S.Literal('changed') }),
])
export type Heard = typeof Heard.Type

/** as much of a frame as there can be of one: all of a reply, or of a source that is written */
export const HEARD_LETTERS = 512 * 1024
