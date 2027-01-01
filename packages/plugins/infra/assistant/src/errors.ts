import { Schema } from 'effect'
export class AssistantRefused extends Schema.TaggedError<AssistantRefused>()(
  'ASSISTANT_REFUSED',
  {
    reason: Schema.Literals([
      'unavailable',
      'missing',
      'conflict',
      'invalid',
      'attachment',
      /** chosen so long ago that it was not kept, or taken away by its owner */
      'file-gone',
      'busy',
      /** the same request may well succeed in a moment; nothing has changed */
      'later',
    ]),
  },
  { httpApiStatus: 409, identifier: 'AssistantRefused' },
) {}
/** why a file did not come to lie beside what is written */
export const FILE_REFUSALS = [
  'too-large',
  /** no more room in their own space, or put there within so many days */
  'space-full',
  'uploads-exceeded',
  /** none in the institution's */
  'tenant-full',
  /** it asks for a password */
  'locked',
  /** nothing here opens such files */
  'unopened',
  'too-long',
  'broken',
  'empty',
  /** it may well go in a moment */
  'later',
] as const
export type FileRefusal = (typeof FILE_REFUSALS)[number]
export class AssistantFileRefused extends Schema.TaggedError<AssistantFileRefused>()(
  'ASSISTANT_FILE_REFUSED',
  { reason: Schema.Literals(FILE_REFUSALS) },
  { httpApiStatus: 409, identifier: 'AssistantFileRefused' },
) {}
export class ConversationFull extends Schema.TaggedError<ConversationFull>()(
  'ASSISTANT_CONVERSATION_FULL',
  {},
  { httpApiStatus: 409, identifier: 'AssistantConversationFull' },
) {}
