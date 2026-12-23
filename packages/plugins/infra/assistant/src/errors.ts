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
export class ConversationFull extends Schema.TaggedError<ConversationFull>()(
  'ASSISTANT_CONVERSATION_FULL',
  {},
  { httpApiStatus: 409, identifier: 'AssistantConversationFull' },
) {}
