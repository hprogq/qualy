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
export const entities = [Conversation, Turn, Message] as const
export const compositeForeignKeys = [
  'alter table assistant_turns add constraint fk_assistant_conversation foreign key (tenant_id, conversation_id) references assistant_conversations (tenant_id, id) on delete cascade',
  'alter table assistant_messages add constraint fk_assistant_turn foreign key (tenant_id, conversation_id, turn_id) references assistant_turns (tenant_id, conversation_id, id) on delete cascade',
]
