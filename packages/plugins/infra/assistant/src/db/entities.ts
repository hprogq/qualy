import { defineEntity } from '@mikro-orm/core'
const p = defineEntity.properties
const base = () => ({
  id: p.uuid().primary().defaultRaw('uuidv7()'),
  tenantId: p.uuid(),
  createdAt: p.datetime().defaultRaw('now()'),
})
const Conversation = defineEntity({
  name: 'AssistantConversation',
  tableName: 'assistant_conversations',
  properties: {
    ...base(),
    ownerId: p.uuid(),
    title: p.text(),
    workRecord: p.json<Record<string, unknown>>(),
    revision: p.integer().default(0),
    lastActiveAt: p.datetime().defaultRaw('now()'),
    deletedAt: p.datetime().nullable(),
  },
  indexes: [
    {
      name: 'uq_assistant_conversation',
      expression:
        'create unique index uq_assistant_conversation on assistant_conversations (tenant_id, id)',
    },
    {
      name: 'idx_assistant_history',
      expression:
        'create index idx_assistant_history on assistant_conversations (tenant_id,owner_id,last_active_at desc,id desc) where deleted_at is null',
    },
    {
      name: 'idx_assistant_retention',
      expression:
        'create index idx_assistant_retention on assistant_conversations (last_active_at)',
    },
  ],
})
const Turn = defineEntity({
  name: 'AssistantTurn',
  tableName: 'assistant_turns',
  properties: {
    ...base(),
    conversationId: p.uuid(),
    idempotencyKey: p.uuid(),
    status: p.string(),
    finishedAt: p.datetime().nullable(),
    errorCode: p.string().nullable(),
    /** the abilities whose tools answered in it, each once: what use is counted by */
    abilities: p.json<string[]>().defaultRaw(`'[]'::jsonb`),
  },
  indexes: [
    {
      name: 'uq_assistant_turn_id',
      expression:
        'create unique index uq_assistant_turn_id on assistant_turns (tenant_id,conversation_id,id)',
    },
    {
      name: 'uq_assistant_turn',
      expression:
        'create unique index uq_assistant_turn on assistant_turns (tenant_id,conversation_id,idempotency_key)',
    },
    {
      name: 'uq_assistant_active',
      expression:
        "create unique index uq_assistant_active on assistant_turns (tenant_id,conversation_id) where status = 'running'",
    },
  ],
})
const Message = defineEntity({
  name: 'AssistantMessage',
  tableName: 'assistant_messages',
  properties: {
    ...base(),
    conversationId: p.uuid(),
    turnId: p.uuid(),
    sequence: p.integer(),
    role: p.string(),
    parts: p.json<Record<string, unknown>>(),
    artifact: p.json<Record<string, unknown>>().nullable(),
    status: p.string().nullable(),
  },
  indexes: [
    {
      name: 'uq_assistant_sequence',
      expression:
        'create unique index uq_assistant_sequence on assistant_messages (tenant_id,conversation_id,sequence)',
    },
  ],
})
/** a file that was sent in a conversation, by the number it goes by there */
const File = defineEntity({
  name: 'AssistantFile',
  tableName: 'assistant_files',
  properties: {
    ...base(),
    conversationId: p.uuid(),
    /** from 1, in the order they came; a model names a file by it */
    number: p.integer(),
    attachmentId: p.uuid(),
  },
  indexes: [
    {
      name: 'uq_assistant_file',
      expression:
        'create unique index uq_assistant_file on assistant_files (tenant_id,conversation_id,number)',
    },
    {
      name: 'idx_assistant_file_attachment',
      expression:
        'create index idx_assistant_file_attachment on assistant_files (tenant_id,attachment_id)',
    },
  ],
})
export const entities = [Conversation, Turn, Message, File] as const
export const compositeForeignKeys = [
  'alter table assistant_turns add constraint fk_assistant_conversation foreign key (tenant_id, conversation_id) references assistant_conversations (tenant_id, id) on delete cascade',
  'alter table assistant_messages add constraint fk_assistant_turn foreign key (tenant_id, conversation_id, turn_id) references assistant_turns (tenant_id, conversation_id, id) on delete cascade',
  'alter table assistant_files add constraint fk_assistant_file_conversation foreign key (tenant_id, conversation_id) references assistant_conversations (tenant_id, id) on delete cascade',
  // a file that was kept for its years after it was taken away leaves nothing behind
  'alter table assistant_files add constraint fk_assistant_file_attachment foreign key (tenant_id, attachment_id) references storage_attachments (tenant_id, id) on delete cascade',
]
