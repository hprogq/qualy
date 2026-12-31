import { defineEntity } from '@mikro-orm/core'
import type { Drafts, Dropped, PageLine, Seen } from '../charters/shapes.ts'
import { tenantOf } from './points.ts'

// The regulations an institution goes by, as its own files say them.
//
// A charter belongs to a unit and lives through editions. An edition is one
// file, read once: its pages with every line of it, and out of them the
// clauses people refer to. While it is being proofread everything but the
// file may be put right; once it is published nothing in it changes any more,
// so whatever refers to one of its clauses refers to words that stay
// (assessment-design §32.130).

const p = defineEntity.properties

export const Charter = defineEntity({
  name: 'Charter',
  tableName: 'charters',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('charters_tenant_id_tenants_id_fkey'),
    /** the unit that keeps it: its rounds and those of the units under it may refer to it */
    orgNodeId: p.uuid(),
    /** what is in force; null until one was published */
    currentEditionId: p.uuid().nullable(),
    /** what is being worked on beside it, or before it */
    draftEditionId: p.uuid().nullable(),
    /** nothing reads it: what of a charter is open is said by each question that goes by it */
    openOriginal: p.boolean().default(false),
    /** when it stopped being in force, for good or until it is taken up again */
    withdrawnAt: p.datetime().nullable(),
    withdrawnBy: p.uuid().nullable(),
    createdAt: p.datetime(),
    createdBy: p.uuid(),
    updatedAt: p.datetime(),
  },
  checks: [
    {
      name: 'chk_charters_withdrawn_shape',
      expression: '(withdrawn_at IS NULL) = (withdrawn_by IS NULL)',
    },
  ],
  indexes: [
    {
      name: 'uq_charters_tenant_id_id',
      expression: 'create unique index uq_charters_tenant_id_id on charters (tenant_id, id)',
    },
    {
      name: 'idx_charters_unit',
      expression: 'create index idx_charters_unit on charters (tenant_id, org_node_id)',
    },
  ],
})

export const CharterEdition = defineEntity({
  name: 'CharterEdition',
  tableName: 'charter_editions',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('charter_editions_tenant_id_tenants_id_fkey'),
    charterId: p.uuid(),
    /** which edition of it this is, from 1 */
    number: p.integer(),
    /** what somebody called it when it was published; one without a name goes by its number */
    label: p.string().length(100).nullable(),
    state: p.string().length(15),
    /** why it could not be read, as a code; with what it was where that is the reason */
    reason: p.string().length(63).nullable(),
    attachmentId: p.uuid(),
    fileName: p.string().length(255),
    /** of its bytes: the same file twice is told by it */
    digest: p.string().length(64).nullable(),
    pagesTotal: p.integer().nullable(),
    pagesRead: p.integer().default(0),
    /** whether its pages can be looked at, or it is a flow of words */
    paged: p.boolean().nullable(),
    title: p.string().length(255),
    code: p.string().length(127).nullable(),
    issuer: p.string().length(255).nullable(),
    effectiveOn: p.date().nullable(),
    summary: p.string().length(500).nullable(),
    /** which of these a model proposed and nobody has put right */
    drafted: p.array().columnType('text[]').defaultRaw(`'{}'`),
    /** another charter this may be a later edition of, or the same file as */
    likelyOf: p.uuid().nullable(),
    likeness: p.string().length(15).nullable(),
    /** what was left out of it without anybody asking */
    remarks: p.array().columnType('text[]').defaultRaw(`'{}'`),
    /** its lines that are in none of the clauses, and why */
    dropped: p.json<Dropped[]>().defaultRaw(`'[]'`),
    /** what became of the proposal to put its long passages in order */
    tidying: p.string().length(15).nullable(),
    /** what a model made of them, until somebody has said which of it is so */
    drafts: p.json<Drafts>().nullable(),
    /** what finds its clauses, by name and number: another one may find others */
    reader: p.string().length(31).nullable(),
    /** one more with every change of anything in it */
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
      name: 'chk_charter_editions_state',
      expression: `state IN ('waiting', 'reading', 'locked', 'unreadable', 'proofreading', 'published', 'replaced', 'dropped')`,
    },
    { name: 'chk_charter_editions_number', expression: 'number >= 1' },
    { name: 'chk_charter_editions_title_not_blank', expression: `btrim(title) <> ''` },
    {
      name: 'chk_charter_editions_likeness',
      expression: `(likely_of IS NULL AND likeness IS NULL) OR likeness IN ('same', 'later', 'refused')`,
    },
    {
      name: 'chk_charter_editions_tidying',
      expression: `tidying IS NULL OR tidying IN ('proposed', 'working', 'drafted', 'failed', 'declined', 'done')`,
    },
    {
      name: 'chk_charter_editions_drafts_shape',
      expression: `(drafts IS NOT NULL) = (tidying IS NOT DISTINCT FROM 'drafted')`,
    },
    {
      name: 'chk_charter_editions_published_shape',
      expression: `(published_at IS NULL) = (published_by IS NULL) AND (published_at IS NOT NULL OR state NOT IN ('published', 'replaced'))`,
    },
  ],
  indexes: [
    {
      name: 'uq_charter_editions_tenant_id_id',
      expression:
        'create unique index uq_charter_editions_tenant_id_id on charter_editions (tenant_id, id)',
    },
    {
      name: 'uq_charter_editions_number',
      expression:
        // one that was taken away again gives its number back
        `create unique index uq_charter_editions_number on charter_editions (tenant_id, charter_id, number) where state <> 'dropped'`,
    },
    {
      name: 'idx_charter_editions_digest',
      expression:
        'create index idx_charter_editions_digest on charter_editions (tenant_id, digest) where digest is not null',
    },
  ],
})

/** one page of an edition's file, or one part of a file that has none */
export const CharterPage = defineEntity({
  name: 'CharterPage',
  tableName: 'charter_pages',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('charter_pages_tenant_id_tenants_id_fkey'),
    editionId: p.uuid(),
    number: p.integer(),
    width: p.float().nullable(),
    height: p.float().nullable(),
    lines: p.json<PageLine[]>(),
    /** who read it, where it did not bring its own words, and what each of them answered */
    seen: p.json<Seen>().nullable(),
    /** too much of it was read in two ways to be put right by anybody but a better scan */
    unclear: p.boolean().default(false),
    /** of the time when every scanned page was held against its picture; nothing asks for them now */
    confirmedAt: p.datetime().nullable(),
    confirmedBy: p.uuid().nullable(),
  },
  indexes: [
    {
      name: 'uq_charter_pages_number',
      expression:
        'create unique index uq_charter_pages_number on charter_pages (tenant_id, edition_id, number)',
    },
  ],
})

/**
 * What a page of a file looks like: a file of its own that the server drew,
 * kept and handed out as any other is. It is of the file and not of an
 * edition, so everything that came out of one file has the same pictures.
 */
export const CharterPicture = defineEntity({
  name: 'CharterPicture',
  tableName: 'charter_pictures',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('charter_pictures_tenant_id_tenants_id_fkey'),
    /** the file it is a page of */
    attachmentId: p.uuid(),
    number: p.integer(),
    pictureId: p.uuid(),
    drawnAt: p.datetime(),
  },
  checks: [{ name: 'chk_charter_pictures_number', expression: 'number >= 1' }],
  indexes: [
    {
      name: 'uq_charter_pictures_page',
      expression:
        'create unique index uq_charter_pictures_page on charter_pictures (tenant_id, attachment_id, number)',
    },
    {
      name: 'uq_charter_pictures_picture',
      expression:
        'create unique index uq_charter_pictures_picture on charter_pictures (tenant_id, picture_id)',
    },
  ],
})

/** a place that was read in two ways, for somebody to say which it is */
export const CharterDoubt = defineEntity({
  name: 'CharterDoubt',
  tableName: 'charter_doubts',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('charter_doubts_tenant_id_tenants_id_fkey'),
    editionId: p.uuid(),
    page: p.integer(),
    /** the line it is in, by its id on the page */
    line: p.string().length(31),
    /** what stands before it and after it in that line, as far as it takes to find it again */
    before: p.string().length(31),
    after: p.string().length(31),
    /** each way it was read; the first of them is in the clause */
    readings: p.array().columnType('text[]'),
    position: p.integer(),
    /** what somebody said it is */
    settled: p.string().length(2000).nullable(),
    settledAt: p.datetime().nullable(),
    settledBy: p.uuid().nullable(),
  },
  checks: [
    {
      name: 'chk_charter_doubts_settled_shape',
      expression: '(settled IS NULL) = (settled_at IS NULL)',
    },
  ],
  indexes: [
    {
      name: 'idx_charter_doubts_edition',
      expression:
        'create index idx_charter_doubts_edition on charter_doubts (tenant_id, edition_id, position)',
    },
  ],
})

/** a section of an edition, or one of the clauses people refer to, in their order */
export const CharterClause = defineEntity({
  name: 'CharterClause',
  tableName: 'charter_clauses',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('charter_clauses_tenant_id_tenants_id_fkey'),
    editionId: p.uuid(),
    /** the same clause in every edition it is in */
    key: p.uuid().defaultRaw('uuidv7()'),
    kind: p.string().length(15),
    position: p.integer(),
    /** how many sections and clauses it stands in */
    depth: p.integer(),
    label: p.string().length(63).default(''),
    /** what it is called among all of them, once they are published (`charters/places.ts`) */
    path: p.string().length(255).default(''),
    seat: p.integer().nullable(),
    /** what a section is called, and what a clause is about in a few words */
    topic: p.string().length(255).default(''),
    /** whether a model proposed that and nobody has put it right */
    topicDrafted: p.boolean().default(false),
    /** its own words, without those of what stands under it (`charters/tree.ts`) */
    body: p.text().default(''),
    /** all it says with everything under it, once they are published */
    whole: p.text().default(''),
    /** and the words of the clauses it stands under, a line to each */
    above: p.text().default(''),
    /** what was read there, once somebody has changed it */
    readBody: p.text().nullable(),
    readLabel: p.string().length(63).nullable(),
    /** the lines of the file it came from */
    lines: p.array().columnType('text[]').defaultRaw(`'{}'`),
    origin: p.string().length(15).defaultRaw(`'file'`),
    /** for one a model made out of passages: which they are, and their very words */
    sources: p.json<{ readonly key: string; readonly words: string }[]>().nullable(),
    /** the number before it is missing */
    gap: p.boolean().default(false),
    editedAt: p.datetime().nullable(),
    editedBy: p.uuid().nullable(),
  },
  checks: [
    { name: 'chk_charter_clauses_kind', expression: `kind IN ('section', 'clause')` },
    { name: 'chk_charter_clauses_origin', expression: `origin IN ('file', 'drafted', 'written')` },
    { name: 'chk_charter_clauses_depth', expression: 'depth BETWEEN 0 AND 20' },
  ],
  indexes: [
    {
      name: 'uq_charter_clauses_tenant_id_id',
      expression:
        'create unique index uq_charter_clauses_tenant_id_id on charter_clauses (tenant_id, id)',
    },
    {
      name: 'uq_charter_clauses_key',
      expression:
        'create unique index uq_charter_clauses_key on charter_clauses (tenant_id, edition_id, key)',
    },
    {
      name: 'idx_charter_clauses_order',
      expression:
        'create index idx_charter_clauses_order on charter_clauses (tenant_id, edition_id, position)',
    },
  ],
})

/** the units a charter was offered to besides those of the unit that keeps it */
export const CharterShare = defineEntity({
  name: 'CharterShare',
  tableName: 'charter_shares',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('charter_shares_tenant_id_tenants_id_fkey'),
    charterId: p.uuid(),
    orgNodeId: p.uuid(),
    sharedAt: p.datetime(),
    sharedBy: p.uuid(),
  },
  indexes: [
    {
      name: 'uq_charter_shares_unit',
      expression:
        'create unique index uq_charter_shares_unit on charter_shares (tenant_id, charter_id, org_node_id)',
    },
  ],
})

/** a clause a question of a round is judged by, in the words of the edition it was taken from */
export const ItemClause = defineEntity({
  name: 'ItemClause',
  tableName: 'item_clauses',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('item_clauses_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    itemId: p.uuid(),
    charterId: p.uuid(),
    clauseId: p.uuid(),
    /** whoever the question is shown to may look at the whole of the charter; the same for all of its clauses here */
    open: p.boolean().default(false),
    /** nothing reads it: a later edition is told of for as long as the question goes by an older one */
    keptOver: p.uuid().nullable(),
    position: p.integer(),
    boundAt: p.datetime(),
    boundBy: p.uuid(),
  },
  indexes: [
    {
      name: 'uq_item_clauses_clause',
      expression:
        'create unique index uq_item_clauses_clause on item_clauses (tenant_id, item_id, clause_id)',
    },
    {
      name: 'idx_item_clauses_round',
      expression:
        'create index idx_item_clauses_round on item_clauses (tenant_id, batch_id, item_id, position)',
    },
    {
      name: 'idx_item_clauses_charter',
      expression: 'create index idx_item_clauses_charter on item_clauses (tenant_id, charter_id)',
    },
  ],
})

/**
 * What a clause is found by. A long one is found by each of its parts; every
 * part says what it is a part of, so that it means something by itself.
 */
export const CharterPassage = defineEntity({
  name: 'CharterPassage',
  tableName: 'charter_passages',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('charter_passages_tenant_id_tenants_id_fkey'),
    editionId: p.uuid(),
    clauseId: p.uuid(),
    words: p.text(),
    /** the pairs of neighbouring letters in it, and its words of other alphabets */
    grams: p.array().columnType('text[]'),
    /** where it stands among all others, and by whose reckoning; null until a model has said */
    vector: p.string().columnType('vector(1024)').nullable(),
    vectorBy: p.string().length(63).nullable(),
  },
  indexes: [
    {
      name: 'idx_charter_passages_edition',
      expression:
        'create index idx_charter_passages_edition on charter_passages (tenant_id, edition_id)',
    },
    {
      name: 'idx_charter_passages_grams',
      expression: 'create index idx_charter_passages_grams on charter_passages using gin (grams)',
    },
  ],
})

/**
 * One question to a model and its answer, word for word, kept for three
 * years. A picture that went with it is named and not kept again.
 */
export const CharterExchange = defineEntity({
  name: 'CharterExchange',
  tableName: 'charter_exchanges',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    /** what it was asked for: an edition, or a question of a round */
    subject: p.uuid(),
    callId: p.uuid(),
    step: p.string().length(31),
    prompt: p.string().length(63),
    asked: p.text(),
    pictures: p.array().columnType('text[]'),
    answered: p.text(),
    at: p.datetime(),
  },
  indexes: [
    {
      name: 'idx_charter_exchanges_subject',
      expression:
        'create index idx_charter_exchanges_subject on charter_exchanges (tenant_id, subject, at)',
    },
    {
      name: 'idx_charter_exchanges_at',
      expression: 'create index idx_charter_exchanges_at on charter_exchanges (at)',
    },
  ],
})

const under = (table: string, name: string, columns: string, target: string, act = 'cascade') =>
  `alter table ${table} add constraint ${name}
     foreign key (${columns}) references ${target} on delete ${act}`

export const charterKeys = [
  // a unit with regulations of its own is not taken away under them
  under(
    'charters',
    'fk_charters_unit',
    'tenant_id, org_node_id',
    'org_nodes (tenant_id, id)',
    'restrict',
  ),
  under(
    'charter_editions',
    'fk_charter_editions_charter',
    'tenant_id, charter_id',
    'charters (tenant_id, id)',
  ),
  under(
    'charter_editions',
    'fk_charter_editions_attachment',
    'tenant_id, attachment_id',
    'storage_attachments (tenant_id, id)',
    'restrict',
  ),
  // the pictures go with the file they are of, and no picture goes while it is one
  under(
    'charter_pictures',
    'fk_charter_pictures_attachment',
    'tenant_id, attachment_id',
    'storage_attachments (tenant_id, id)',
  ),
  under(
    'charter_pictures',
    'fk_charter_pictures_picture',
    'tenant_id, picture_id',
    'storage_attachments (tenant_id, id)',
    'restrict',
  ),
  ...(['charter_pages', 'charter_doubts', 'charter_clauses', 'charter_passages'] as const).map(
    (table) =>
      under(
        table,
        `fk_${table}_edition`,
        'tenant_id, edition_id',
        'charter_editions (tenant_id, id)',
      ),
  ),
  under(
    'charter_passages',
    'fk_charter_passages_clause',
    'tenant_id, clause_id',
    'charter_clauses (tenant_id, id)',
  ),
  under(
    'charter_shares',
    'fk_charter_shares_charter',
    'tenant_id, charter_id',
    'charters (tenant_id, id)',
  ),
  under(
    'charter_shares',
    'fk_charter_shares_unit',
    'tenant_id, org_node_id',
    'org_nodes (tenant_id, id)',
  ),
  under(
    'item_clauses',
    'fk_item_clauses_item',
    'tenant_id, batch_id, item_id',
    'assessment_items (tenant_id, batch_id, id)',
  ),
  // what a round is judged by stays, whatever becomes of the library
  under(
    'item_clauses',
    'fk_item_clauses_clause',
    'tenant_id, clause_id',
    'charter_clauses (tenant_id, id)',
    'restrict',
  ),
  under(
    'item_clauses',
    'fk_item_clauses_charter',
    'tenant_id, charter_id',
    'charters (tenant_id, id)',
    'restrict',
  ),
]
