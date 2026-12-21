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
    ]),
  },
  { httpApiStatus: 409, identifier: 'AssistantRefused' },
) {}
export class ConversationFull extends Schema.TaggedError<ConversationFull>()(
  'ASSISTANT_CONVERSATION_FULL',
  {},
  { httpApiStatus: 409, identifier: 'AssistantConversationFull' },
) {}
