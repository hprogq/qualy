import { runMigrations, MIGRATIONS_FOLDER } from '@qualy/plugin-database/migrator'
import { type AiFeature } from '../src/plugin.ts'
import { LlmFeatures } from '../src/server/features.ts'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { literal } from '@qualy/text'
import { lineageBefore, createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { feature, run, ok, seed } from './support/tenant.ts'

// A tenant that confirmed the assistant before its settings had a history:
// what it agreed to stays as it was, and nothing opens on its own.

describe.runIf(postgresAvailable)('the assistant settings migration', () => {
  const cap: AiFeature = {
    ...feature,
    code: 'test.formula',
    service: feature.code,
    retention: [],
    purpose: { id: 'formula.write', label: literal('Write') },
    data: [{ id: 'formula.data', label: literal('Formula') }],
  }
  const options = { features: [feature, cap] }

  it('preserves pre-agreement confirmations and conversations without granting new capabilities', async () => {
    const db = await createTestContext('llm-upgrade', {
      migrations: 'apply',
      migrationsFolder: lineageBefore(
        '20261222143100_llm-capability-changes.sql',
        'llm-before-agreement',
      ),
    })
    try {
      const { admin } = ok(await run(db.url, seed('older'), options))
      const args = [admin.tenantId, admin.userId]
      await db.query(
        "insert into llm_feature_confirmations (tenant_id,confirmed_by,feature,kind,locale,body,body_digest,disclosure,conditions,confirmed_at) values ($1,$2,'test.chat','enable','zh-CN','original','digest','{}','[]',now())",
        args,
      )
      await db.query(
        'insert into llm_features select tenant_id,feature,true,conditions,id,confirmed_at,confirmed_by from llm_feature_confirmations',
      )
      await db.query(
        "insert into assistant_conversations(tenant_id,owner_id,title,work_record) values($1,$2,'history','{}')",
        args,
      )
      const original = async () => [
        await db.query('select * from llm_feature_confirmations'),
        await db.query('select * from assistant_conversations'),
      ]
      const previous = await original()
      await runMigrations(db.url, { folder: MIGRATIONS_FOLDER, entities: [] })
      expect(await original()).toEqual(previous)
      const list = ok(
        await run(
          db.url,
          Effect.flatMap(LlmFeatures, (f) => f.admin.settings(admin, 'zh-CN')),
          options,
        ),
      )
      expect([list.service, ...list.capabilities].map((i) => i.state)).toEqual(['paused', 'off'])
      expect((await db.query('select * from llm_changes')).rows).toEqual([])
    } finally {
      await db.dispose()
    }
  })
})
