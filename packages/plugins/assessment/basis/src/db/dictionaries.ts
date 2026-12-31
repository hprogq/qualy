import { defineEntity } from '@mikro-orm/core'
import type { Cells, Column } from '../dictionaries/columns.ts'
import type { SourcePage } from '../dictionaries/sources.ts'
import type { FoundTable } from '../dictionaries/tables.ts'
import { tenantOf } from './points.ts'

// The lists an institution looks things up in: a row to each thing, by its
// name, with whatever there is to know of it (assessment-design §32.130 ⑦).
//
// A dictionary belongs to a unit and lives through editions, as a charter
// does. Its rows are not copied from one edition to the next: each says since
// which edition it stands as it does and until which, so that every edition
// ever published can be read, and a list of thousands costs no more than what
// was changed in it. What nobody has published yet is an edition as well, one
// number further on.

const p = defineEntity.properties

export const Dictionary = defineEntity({
  name: 'Dictionary',
  tableName: 'dictionaries',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('dictionaries_tenant_id_tenants_id_fkey'),
    /** the unit that keeps it: its rounds and those of the units under it may refer to it */
    orgNodeId: p.uuid(),
    name: p.string().length(255),
    /** what is in force; null until one was published */
    currentEditionId: p.uuid().nullable(),
    /** what is being changed beside it, or before it */
    draftEditionId: p.uuid().nullable(),
    withdrawnAt: p.datetime().nullable(),
    withdrawnBy: p.uuid().nullable(),
    createdAt: p.datetime(),
    createdBy: p.uuid(),
    updatedAt: p.datetime(),
    updatedBy: p.uuid(),
  },
  checks: [
    { name: 'chk_dictionaries_name_not_blank', expression: `btrim(name) <> ''` },
    {
      name: 'chk_dictionaries_withdrawn_shape',
      expression: '(withdrawn_at IS NULL) = (withdrawn_by IS NULL)',
    },
  ],
  indexes: [
    {
      name: 'uq_dictionaries_tenant_id_id',
      expression:
        'create unique index uq_dictionaries_tenant_id_id on dictionaries (tenant_id, id)',
    },
    {
      name: 'idx_dictionaries_unit',
      expression: 'create index idx_dictionaries_unit on dictionaries (tenant_id, org_node_id)',
    },
  ],
})

export const DictionaryEdition = defineEntity({
  name: 'DictionaryEdition',
  tableName: 'dictionary_editions',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('dictionary_editions_tenant_id_tenants_id_fkey'),
    dictionaryId: p.uuid(),
    /** which edition of it this is, from 1 */
    number: p.integer(),
    state: p.string().length(15),
    /** what the dictionary was called when it was published */
    name: p.string().length(255),
    /** what whoever published it calls this edition of it */
    label: p.string().length(100).nullable(),
    columns: p.json<Column[]>(),
    /** how many rows it has, how many of its keys stand on more than one, and how much is new in it */
    rows: p.integer().default(0),
    repeated: p.integer().default(0),
    changes: p.integer().default(0),
    /** one more every time anything of it is saved */
    revision: p.integer().default(1),
    createdAt: p.datetime(),
    createdBy: p.uuid(),
    updatedAt: p.datetime(),
    updatedBy: p.uuid(),
    publishedAt: p.datetime().nullable(),
    publishedBy: p.uuid().nullable(),
  },
  checks: [
    {
      name: 'chk_dictionary_editions_state',
      expression: `state IN ('draft', 'published', 'replaced')`,
    },
    { name: 'chk_dictionary_editions_number', expression: 'number >= 1' },
    {
      name: 'chk_dictionary_editions_published_shape',
      expression: `(published_at IS NULL) = (published_by IS NULL) AND (published_at IS NULL) = (state = 'draft')`,
    },
  ],
  indexes: [
    {
      name: 'uq_dictionary_editions_tenant_id_id',
      expression:
        'create unique index uq_dictionary_editions_tenant_id_id on dictionary_editions (tenant_id, id)',
    },
    {
      name: 'uq_dictionary_editions_number',
      expression:
        'create unique index uq_dictionary_editions_number on dictionary_editions (tenant_id, dictionary_id, number)',
    },
  ],
})

/** a row as it stands from one edition on, until the one that has it otherwise or not at all */
export const DictionaryRow = defineEntity({
  name: 'DictionaryRow',
  tableName: 'dictionary_rows',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('dictionary_rows_tenant_id_tenants_id_fkey'),
    dictionaryId: p.uuid(),
    /** which row it is, whatever becomes of what it says */
    key: p.uuid(),
    /** the first edition it stands in as it does, and the first it does not */
    since: p.integer(),
    until: p.integer().nullable(),
    /** a row that is put between two others stands between them, and moves none of them */
    position: p.float().columnType('double precision'),
    /** what is in its cells as it was written, by the keys of the columns */
    cells: p.json<Cells>(),
    /**
     * What a file has otherwise for some of them, until somebody decides. It is
     * said of the draft alone, and no edition is published while any is left.
     */
    offered: p.json<Cells>().nullable(),
    /** one more with every change of the row */
    revision: p.integer().default(1),
    changedAt: p.datetime(),
    changedBy: p.uuid(),
  },
  checks: [
    {
      name: 'chk_dictionary_rows_stands',
      expression: 'since >= 1 AND (until IS NULL OR until > since)',
    },
  ],
  indexes: [
    {
      name: 'uq_dictionary_rows_since',
      expression:
        'create unique index uq_dictionary_rows_since on dictionary_rows (tenant_id, dictionary_id, key, since)',
    },
    {
      name: 'uq_dictionary_rows_standing',
      expression:
        'create unique index uq_dictionary_rows_standing on dictionary_rows (tenant_id, dictionary_id, key) where until is null',
    },
    {
      name: 'idx_dictionary_rows_order',
      expression:
        'create index idx_dictionary_rows_order on dictionary_rows (tenant_id, dictionary_id, position)',
    },
  ],
})

/** the units a dictionary was offered to besides those of the unit that keeps it */
export const DictionaryShare = defineEntity({
  name: 'DictionaryShare',
  tableName: 'dictionary_shares',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('dictionary_shares_tenant_id_tenants_id_fkey'),
    dictionaryId: p.uuid(),
    orgNodeId: p.uuid(),
    sharedAt: p.datetime(),
    sharedBy: p.uuid(),
  },
  indexes: [
    {
      name: 'uq_dictionary_shares_unit',
      expression:
        'create unique index uq_dictionary_shares_unit on dictionary_shares (tenant_id, dictionary_id, org_node_id)',
    },
  ],
})

/**
 * A file somebody brought, and the tables that were found in it for as long
 * as they decide what is to become of them. It is of no dictionary until then;
 * a file two were made of is there once for each.
 *
 * One whose pages are pictures has no tables before models have read it, which
 * goes on by itself once somebody has said whose the dictionary is to be.
 */
export const DictionaryImport = defineEntity({
  name: 'DictionaryImport',
  tableName: 'dictionary_imports',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('dictionary_imports_tenant_id_tenants_id_fkey'),
    dictionaryId: p.uuid().nullable(),
    attachmentId: p.uuid(),
    fileName: p.string().length(255),
    /** nothing any more once it is in the dictionary, and nothing yet while it is being read */
    tables: p.json<FoundTable[]>().nullable(),
    /** what stands on its pages and where, for a file that has any: it is looked up beside the rows */
    pages: p.json<SourcePage[]>().nullable(),
    /** how far the reading of one has got whose pages are pictures; null for every other, and once it is done */
    reading: p.string().length(15).nullable(),
    /** why it could not be read, as a code */
    reason: p.string().length(63).nullable(),
    pagesTotal: p.integer().nullable(),
    pagesRead: p.integer().default(0),
    /** the unit that keeps what will be made of it */
    orgNodeId: p.uuid().nullable(),
    createdAt: p.datetime(),
    createdBy: p.uuid(),
    /** the edition it went into, and when */
    appliedTo: p.integer().nullable(),
    appliedAt: p.datetime().nullable(),
  },
  checks: [
    {
      name: 'chk_dictionary_imports_applied_shape',
      expression:
        '(applied_at IS NULL) = (applied_to IS NULL) AND (applied_at IS NULL) = (tables IS NOT NULL OR reading IS NOT NULL) AND (applied_at IS NULL OR dictionary_id IS NOT NULL)',
    },
    {
      name: 'chk_dictionary_imports_reading',
      expression: `reading IS NULL OR (tables IS NULL AND (reading = 'held' OR (reading IN ('waiting', 'reading', 'unreadable') AND org_node_id IS NOT NULL)))`,
    },
  ],
  indexes: [
    {
      name: 'idx_dictionary_imports_dictionary',
      expression:
        'create index idx_dictionary_imports_dictionary on dictionary_imports (tenant_id, dictionary_id, created_at)',
    },
    {
      name: 'idx_dictionary_imports_attachment',
      expression:
        'create index idx_dictionary_imports_attachment on dictionary_imports (tenant_id, attachment_id)',
    },
    {
      name: 'idx_dictionary_imports_reading',
      expression:
        'create index idx_dictionary_imports_reading on dictionary_imports (tenant_id, created_at) where org_node_id is not null and reading is not null',
    },
  ],
})

/** a dictionary the claims of a question are looked up in, as the edition it was taken in */
export const ItemDictionary = defineEntity({
  name: 'ItemDictionary',
  tableName: 'item_dictionaries',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('item_dictionaries_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    itemId: p.uuid(),
    dictionaryId: p.uuid(),
    editionId: p.uuid(),
    /** nothing reads it: a later edition is told of for as long as the question goes by an older one */
    keptOver: p.uuid().nullable(),
    position: p.integer(),
    boundAt: p.datetime(),
    boundBy: p.uuid(),
  },
  indexes: [
    {
      name: 'uq_item_dictionaries_dictionary',
      expression:
        'create unique index uq_item_dictionaries_dictionary on item_dictionaries (tenant_id, item_id, dictionary_id)',
    },
    {
      name: 'idx_item_dictionaries_round',
      expression:
        'create index idx_item_dictionaries_round on item_dictionaries (tenant_id, batch_id, item_id, position)',
    },
    {
      name: 'idx_item_dictionaries_dictionary',
      expression:
        'create index idx_item_dictionaries_dictionary on item_dictionaries (tenant_id, dictionary_id)',
    },
  ],
})

const under = (table: string, name: string, columns: string, target: string, act = 'cascade') =>
  `alter table ${table} add constraint ${name}
     foreign key (${columns}) references ${target} on delete ${act}`

const OWNED = [
  'dictionary_editions',
  'dictionary_rows',
  'dictionary_shares',
  'dictionary_imports',
] as const

export const dictionaryKeys = [
  // a unit with dictionaries of its own is not taken away under them
  under(
    'dictionaries',
    'fk_dictionaries_unit',
    'tenant_id, org_node_id',
    'org_nodes (tenant_id, id)',
    'restrict',
  ),
  ...OWNED.map((table) =>
    under(
      table,
      `fk_${table}_dictionary`,
      'tenant_id, dictionary_id',
      'dictionaries (tenant_id, id)',
    ),
  ),
  under(
    'dictionary_shares',
    'fk_dictionary_shares_unit',
    'tenant_id, org_node_id',
    'org_nodes (tenant_id, id)',
  ),
  // the store forgets a file nobody took into anything, and what was read of it goes with it
  under(
    'dictionary_imports',
    'fk_dictionary_imports_attachment',
    'tenant_id, attachment_id',
    'storage_attachments (tenant_id, id)',
  ),
  // one that is still read for a unit goes with it
  under(
    'dictionary_imports',
    'fk_dictionary_imports_unit',
    'tenant_id, org_node_id',
    'org_nodes (tenant_id, id)',
  ),
  under(
    'item_dictionaries',
    'fk_item_dictionaries_item',
    'tenant_id, batch_id, item_id',
    'assessment_items (tenant_id, batch_id, id)',
  ),
  // what a round looks things up in stays, whatever becomes of the library
  under(
    'item_dictionaries',
    'fk_item_dictionaries_dictionary',
    'tenant_id, dictionary_id',
    'dictionaries (tenant_id, id)',
    'restrict',
  ),
  under(
    'item_dictionaries',
    'fk_item_dictionaries_edition',
    'tenant_id, edition_id',
    'dictionary_editions (tenant_id, id)',
    'restrict',
  ),
]
