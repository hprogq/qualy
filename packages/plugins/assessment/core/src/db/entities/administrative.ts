import { defineEntity } from '@mikro-orm/core'
import { p, tenantOf } from './columns.ts'

/**
 * The tenant-scoped composite foreign keys, including the two that reach into
 * org and auth - which is why the descriptor declares database dependencies
 * on both.
 *
 * Delete rules are the data-retention policy: batch-owned rows go with their
 * batch, but rows recording that a person took part refuse to lose their
 * subject - a user, node or type referenced by assessment history cannot be
 * deleted out from under it.
 *
 * current_phase_id sets null column-wise (postgres 15+ syntax) because a
 * plain SET NULL would null tenant_id too, and because the projection must
 * not block deleting a draft batch's phases.
 */
/**
 * One bulk administrative act that actually happened.
 *
 * There is no draft state and no failed row, because there is no row until
 * a whole import has been written: a preview is arithmetic, not history.
 * That is what keeps the table honest - every row in it names a file that
 * was read, a question version it was read against, and a number of facts
 * that exist.
 *
 * It is provenance and nothing else. It never scores, and the count it
 * carries is what WAS imported, never what is currently in effect: the
 * current effect is the entries' own status, aggregated when somebody asks,
 * so the two can never drift into disagreeing.
 */
export const AdministrativeEntryImport = defineEntity({
  name: 'AdministrativeEntryImport',
  tableName: 'administrative_entry_imports',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('administrative_entry_imports_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    itemId: p.uuid(),
    // frozen: the question version every row in this import was read against
    itemRevisionId: p.uuid(),
    // the workbook as it was sent, bound in the same transaction that writes
    // this row - so there is never an import without one, and the file cannot
    // be deleted out from under the import that names it
    sourceAttachmentId: p.uuid(),
    // the file's own name and size as they were, so the record still reads
    // once the attachment is retired
    filenameSnapshot: p.string().length(255),
    sizeBytes: p.bigint(),
    contentHashAlgorithm: p.string().length(32).nullable(),
    contentHash: p.string().length(128).nullable(),
    actorId: p.uuid().nullable(),
    defaultBasis: p.string().length(500).nullable(),
    importedCount: p.integer(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  indexes: [
    {
      // (tenant_id, id) backs the tenant-scoped composite foreign keys the
      // rows and the events hang off: a plain primary key on id alone is not
      // something a composite reference can name
      name: 'uq_administrative_entry_imports_tenant_id_id',
      expression:
        'create unique index uq_administrative_entry_imports_tenant_id_id on administrative_entry_imports (tenant_id, id)',
    },
    {
      // One upload, one import. The workbook is bound rather than consumed -
      // binding an already-bound attachment answers with its metadata, which
      // is right for a general store and wrong as a one-shot - so nothing
      // else stopped the same file from being committed twice and writing a
      // second set of official facts. A lost HTTP response and a second
      // press are the ordinary way that happens, and the round would carry
      // both. Re-importing the same spreadsheet on purpose means uploading
      // it again, which is a new attachment and a new import.
      name: 'uq_administrative_entry_imports_source',
      expression:
        'create unique index uq_administrative_entry_imports_source on administrative_entry_imports (tenant_id, source_attachment_id)',
    },
    {
      name: 'idx_administrative_entry_imports_batch',
      expression:
        'create index idx_administrative_entry_imports_batch on administrative_entry_imports (tenant_id, batch_id, created_at desc, id)',
    },
  ],
})

/**
 * Which row of which workbook became which fact.
 *
 * Only provenance: the payload, the determination and the basis already
 * live on the entry's own revision and recognition, and a second copy here
 * would be a second truth to keep in step. This answers one question -
 * "row 37 of that file became entry abc" - and nothing else.
 */
export const AdministrativeEntryImportRow = defineEntity({
  name: 'AdministrativeEntryImportRow',
  tableName: 'administrative_entry_import_rows',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('administrative_entry_import_rows_tenant_id_tenants_id_fkey'),
    importId: p.uuid(),
    sourceRowNo: p.integer(),
    // the entry's own participant, and the key refuses any other: this is
    // what deciding who may read the import joins through, so a row naming
    // one person and pointing at another's fact would change who can see it
    participantId: p.uuid(),
    entryId: p.uuid(),
    // what the file said the person was called, kept as it was written: it
    // is how a reader recognises the row they filled in
    businessNoSnapshot: p.string().length(100).nullable(),
    displayNameSnapshot: p.string().length(255).nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  indexes: [
    {
      name: 'uq_administrative_entry_import_rows_row',
      expression:
        'create unique index uq_administrative_entry_import_rows_row on administrative_entry_import_rows (tenant_id, import_id, source_row_no)',
    },
    {
      // one fact comes from one row of one file, or provenance means nothing
      name: 'uq_administrative_entry_import_rows_entry',
      expression:
        'create unique index uq_administrative_entry_import_rows_entry on administrative_entry_import_rows (tenant_id, entry_id)',
    },
  ],
})

/**
 * Something done to a whole import, as opposed to something done to one
 * fact inside it.
 *
 * A single withdrawal already writes its own entry event. This answers the
 * question that one cannot: why these hundred and twenty went together.
 */
export const AdministrativeEntryImportEvent = defineEntity({
  name: 'AdministrativeEntryImportEvent',
  tableName: 'administrative_entry_import_events',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('administrative_entry_import_events_tenant_id_tenants_id_fkey'),
    importId: p.uuid(),
    kind: p.string().length(32),
    actorId: p.uuid().nullable(),
    reason: p.string().length(500).nullable(),
    affectedCount: p.integer(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  indexes: [
    {
      name: 'idx_administrative_entry_import_events_import',
      expression:
        'create index idx_administrative_entry_import_events_import on administrative_entry_import_events (tenant_id, import_id, created_at desc)',
    },
  ],
})

/**
 * One administrative finding, settled on several people at once.
 *
 * The same provenance idea as an import and for the same reason, minus the
 * file: an import can point at the workbook to say which facts went
 * together, and this cannot, so it has to say so itself. Without it there
 * would be no way to withdraw an act - only to withdraw findings one at a
 * time and hope the set was remembered right.
 *
 * `target_kind` and `target_spec` are history, never a rule (§32.78). They
 * record that somebody chose "these units, these kinds of person" on a
 * Tuesday; they are NEVER resolved again. Who this act reached is the rows
 * below and only the rows below - re-running the selection later would
 * reach people who never got the finding and miss people who since moved
 * away. The same distinction `roster_imports` already draws: a record of an
 * act, not a definition.
 */
export const AdministrativeRecordOperation = defineEntity({
  name: 'AdministrativeRecordOperation',
  tableName: 'administrative_record_operations',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('administrative_record_operations_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    itemId: p.uuid(),
    // frozen: the question version every finding in this act was written
    // against, exactly as an import freezes one
    itemRevisionId: p.uuid(),
    // how the targets were found, for somebody reading the history later
    targetKind: p.string().length(16),
    // the selection as it was made: unit ids and kinds of person for an
    // organizational pick, the ids named for a by-person one. jsonb because
    // it is a snapshot - foreign keys would chain it back to live rows and
    // stop it being one, and a unit deleted afterwards must not erase the
    // record that it was used
    targetSpec: p.json<Record<string, unknown>>(),
    actorId: p.uuid().nullable(),
    recordedCount: p.integer(),
    /**
     * The press this act came of, minted by the screen that confirmed it.
     *
     * An import can say "one upload, one import" by pointing at the file;
     * this has no file, so the press itself is the identity. Without it a
     * lost response and a second press wrote a second complete set of
     * approved findings on the same people - doubling a penalty, with
     * nothing in the schema able to notice.
     */
    idempotencyKey: p.uuid(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_administrative_record_operations_target_kind',
      expression: `target_kind IN ('people', 'organization')`,
    },
  ],
  indexes: [
    {
      // (tenant_id, id) backs the tenant-scoped composite keys the rows and
      // events hang off, the way the imports table does
      name: 'uq_administrative_record_operations_tenant_id_id',
      expression:
        'create unique index uq_administrative_record_operations_tenant_id_id on administrative_record_operations (tenant_id, id)',
    },
    {
      name: 'idx_administrative_record_operations_batch',
      expression:
        'create index idx_administrative_record_operations_batch on administrative_record_operations (tenant_id, batch_id, created_at desc, id)',
    },
    {
      // one press, one act
      name: 'uq_administrative_record_operations_press',
      expression:
        'create unique index uq_administrative_record_operations_press on administrative_record_operations (tenant_id, batch_id, idempotency_key)',
    },
  ],
})

/**
 * Which finding of that act landed on whom.
 *
 * The frozen target set. Withdrawal walks these rows; it never goes back to
 * `target_spec`. Only provenance, like an import's rows: the payload, the
 * determination and the basis live on the entry's own revision, and a second
 * copy here would be a second truth to keep in step.
 */
export const AdministrativeRecordOperationRow = defineEntity({
  name: 'AdministrativeRecordOperationRow',
  tableName: 'administrative_record_operation_rows',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('administrative_record_operation_rows_tenant_id_tenants_id_fkey'),
    operationId: p.uuid(),
    // the entry's own participant, and the composite key below refuses any
    // other: reading who may see this act joins through it
    participantId: p.uuid(),
    entryId: p.uuid(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  indexes: [
    {
      // one act reaches one participant once; a second finding on the same
      // person is a second act
      name: 'uq_administrative_record_operation_rows_participant',
      expression:
        'create unique index uq_administrative_record_operation_rows_participant on administrative_record_operation_rows (tenant_id, operation_id, participant_id)',
    },
    {
      // one fact comes from one act, or provenance means nothing
      name: 'uq_administrative_record_operation_rows_entry',
      expression:
        'create unique index uq_administrative_record_operation_rows_entry on administrative_record_operation_rows (tenant_id, entry_id)',
    },
  ],
})

/**
 * Something done to a whole act, as opposed to one finding inside it.
 *
 * A single withdrawal writes its own entry event; this answers what that one
 * cannot - why these thirty-six went together. Same shape as an import's
 * events, because it is the same question.
 */
export const AdministrativeRecordOperationEvent = defineEntity({
  name: 'AdministrativeRecordOperationEvent',
  tableName: 'administrative_record_operation_events',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('administrative_record_operation_events_tenant_id_tenants_id_fkey'),
    operationId: p.uuid(),
    kind: p.string().length(32),
    actorId: p.uuid().nullable(),
    reason: p.string().length(500).nullable(),
    affectedCount: p.integer(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  indexes: [
    {
      name: 'idx_administrative_record_operation_events_operation',
      expression:
        'create index idx_administrative_record_operation_events_operation on administrative_record_operation_events (tenant_id, operation_id, created_at desc)',
    },
  ],
})
