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
      'busy',
      /** the same request may well succeed in a moment; nothing has changed */
      'later',
    ]),
  },
  { httpApiStatus: 409, identifier: 'AssistantRefused' },
) {}
/** what was typed or attached holds something that is not to be sent to a provider */
export class SensitiveInput extends Schema.TaggedError<SensitiveInput>()(
  'ASSISTANT_SENSITIVE_INPUT',
  {
    found: Schema.Array(
      Schema.Struct({
        kind: Schema.Literals(['identity', 'secret']),
        /** the file it is in; null for what was typed */
        file: Schema.NullOr(Schema.String),
        /** its first and last characters, for the person who wrote it to find it by */
        excerpt: Schema.String,
      }),
    ),
  },
  { httpApiStatus: 422, identifier: 'AssistantSensitiveInput' },
) {}
export class ConversationFull extends Schema.TaggedError<ConversationFull>()(
  'ASSISTANT_CONVERSATION_FULL',
  {},
  { httpApiStatus: 409, identifier: 'AssistantConversationFull' },
) {}
