import { Schema } from 'effect'
import {
  boundedInt,
  changed,
  numberedPageOf,
  numberedPageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  InvalidMove,
  NodeConflict,
  NodeInUse,
  TypeConflict,
  RuleCycle,
  RuleInUse,
  RuleInvalid,
  TypeInUse,
  AssignmentIncompatible,
  NodeHasChildren,
  NodeParentDeleted,
  NodeIsRoot,
  NodeNotFound,
  PlacementBlocked,
  RuleViolation,
  TypeNotFound,
} from './server/errors.ts'

// The endpoints this plugin serves, as definitions only.
//
// The paths are frozen (tools/tests/support/frozen-routes.ts). A state change
// is an idempotent replacement rather than an action segment, which is why
// moving units is a PUT on where they stand and not a POST to /move. What is
// done to units is done to as many as are named, all of them or none: somebody
// who sets up a new year makes and moves them by the dozen.

// Payload primitives only, the constants the contract declares. A
// response DTO keeps a bare String: it describes what is stored, and putting an
// input constraint there would refuse to encode a legitimate row written before
// the rule tightened.
//
// A node name is allowed to be longer than a type name because it names a real
// place rather than a category.
const nodeName = trimmedName(255)
const typeName = trimmedName(100)
const sortOrder = boundedInt(0, 32767)

// The wire shape stays camelCase, as the contract declares it. Rows come out
// of the database in snake_case, and letting that reach the client would make
// the two runtimes describe the same record differently.
const orgType = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  sortOrder: Schema.Number,
  createdAt: Schema.String,
})

const orgNode = Schema.Struct({
  id: Schema.String,
  parentId: Schema.NullOr(Schema.String),
  orgTypeId: Schema.String,
  name: Schema.String,
  depth: Schema.Number,
  sortOrder: Schema.Number,
  // what this caller may do, so the client hides controls it cannot use. This
  // does not replace the api's own authorization; it only stops the interface
  // offering actions that would be refused.
  manageable: Schema.Boolean,
  subtreeManageable: Schema.Boolean,
  // and how much of the answer is about this node: a reader whose reach ends
  // here is sent the node alone, which on its own is indistinguishable from a
  // unit that holds nothing
  subtreeVisible: Schema.Boolean,
})

const orgRule = Schema.Struct({
  parentTypeId: Schema.String,
  childTypeId: Schema.String,
})

/** units named in one request; past this somebody does it in turns */
const nodeIds = Schema.Array(uuidInput).check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** the page of another plugin where something can be dealt with */
const target = Schema.NullOr(
  Schema.Struct({
    pageId: Schema.String,
    params: Schema.Record(Schema.String, Schema.String),
    search: Schema.Record(Schema.String, Schema.String),
  }),
)

const ruleInput = Schema.Struct({ parentTypeId: uuidInput, childTypeId: uuidInput })
const rulesInput = Schema.Array(ruleInput).check(Schema.isMaxLength(500))

export const orgApiGroup = HttpApiGroup.make('org')
  .add(
    // the whole authorized projection, or one node's subtree when asked. A self
    // anchor yields the node alone; only a subtree anchor yields what is below.
    HttpApiEndpoint.get('getTree', '/org/tree', {
      query: Schema.Struct({ nodeId: Schema.optional(uuidInput) }),
      success: Schema.Struct({
        // Entry points of the authorized projection, not tenant roots. A tenant
        // has one physical root; disjoint grants can expose several branches
        // without exposing their shared ancestors.
        roots: Schema.Array(Schema.String),
        nodes: Schema.Array(orgNode),
      }),
      error: [NodeNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getNode', '/org/nodes/:nodeId', {
      params: Schema.Struct({ nodeId: uuidInput }),
      success: Schema.Struct({ node: orgNode, createdAt: Schema.String }),
      // a node the caller cannot see answers exactly as a missing one
      error: [NodeNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('createNodes', '/org/nodes', {
      payload: Schema.Struct({
        parentId: uuidInput,
        orgTypeId: uuidInput,
        names: Schema.Array(nodeName).check(Schema.isMinLength(1), Schema.isMaxLength(200)),
      }),
      success: Schema.Struct({ nodes: Schema.Array(orgNode) }),
      error: [NodeNotFound, TypeNotFound, RuleViolation, AccessDenied, NodeConflict, NodeInUse],
    }).middleware(Authenticated),
  )
  .add(
    // Units after ones that stand already, one under another as those are,
    // each under the name given for it. The answer is the ones right under the
    // parent; the people and the duties at the ones copied stay there.
    HttpApiEndpoint.post('copyNodes', '/org/node-copies', {
      payload: Schema.Struct({
        parentId: uuidInput,
        units: Schema.Array(Schema.Struct({ sourceId: uuidInput, name: nodeName })).check(
          Schema.isMinLength(1),
          Schema.isMaxLength(2000),
        ),
      }),
      success: Schema.Struct({ nodes: Schema.Array(orgNode) }),
      error: [NodeNotFound, TypeNotFound, RuleViolation, AccessDenied, NodeConflict, NodeInUse],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.patch('renameNode', '/org/nodes/:nodeId', {
      params: Schema.Struct({ nodeId: uuidInput }),
      payload: Schema.Struct({ name: nodeName }),
      // the updated row, as the contract declares: answering ok makes a client
      // re-read to learn what it just wrote
      success: Schema.Struct({ node: orgNode }),
      error: [NodeNotFound, AccessDenied, NodeConflict, NodeInUse],
    }).middleware(Authenticated),
  )
  .add(
    // the units under one in this order, those left out after them; null puts
    // them back by name
    HttpApiEndpoint.put('orderChildren', '/org/nodes/:nodeId/child-order', {
      params: Schema.Struct({ nodeId: uuidInput }),
      payload: Schema.Struct({
        childIds: Schema.NullOr(Schema.Array(uuidInput).check(Schema.isMaxLength(2000))),
      }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [NodeNotFound, AccessDenied, NodeConflict, NodeInUse],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.put('setNodeTypes', '/org/node-types', {
      payload: Schema.Struct({ nodeIds, orgTypeId: uuidInput }),
      success: Schema.Struct({ nodes: Schema.Array(orgNode) }),
      // every way this can be refused, each carrying its own status. The caller
      // has to deal with them, which is the point of declaring them here.
      error: [
        NodeNotFound,
        NodeIsRoot,
        TypeNotFound,
        RuleViolation,
        AssignmentIncompatible,
        PlacementBlocked,
        AccessDenied,
        NodeConflict,
        NodeInUse,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.put('setNodePlacements', '/org/node-placements', {
      payload: Schema.Struct({ nodeIds, parentId: uuidInput }),
      success: Schema.Struct({ nodes: Schema.Array(orgNode) }),
      error: [
        NodeNotFound,
        NodeIsRoot,
        InvalidMove,
        RuleViolation,
        AccessDenied,
        NodeConflict,
        NodeInUse,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // what a move would change beyond the tree - the people who go along, the
    // duties held from above, the rounds under way - said by the plugins that
    // own those things, to whoever may make the move
    HttpApiEndpoint.post('previewMove', '/org/move-previews', {
      payload: Schema.Struct({ nodeIds, parentId: uuidInput }),
      success: Schema.Struct({
        effects: Schema.Array(
          Schema.Struct({
            kind: Schema.String,
            label: Schema.String,
            lines: Schema.Array(
              Schema.Struct({ said: Schema.String, names: Schema.Array(Schema.String) }),
            ),
          }),
        ),
      }),
      error: [NodeNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // What holds units in place, asked before a delete is offered: their own
    // children, and whatever the plugins above org say is pointing at them.
    // Org cannot see those tables, so it cannot answer this alone - and
    // answering "something" after the delete failed sent the reader searching
    // the whole product for a reference nothing would show them.
    HttpApiEndpoint.post('checkDeletion', '/org/deletion-checks', {
      payload: Schema.Struct({ nodeIds }),
      success: Schema.Struct({
        units: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            name: Schema.String,
            isRoot: Schema.Boolean,
            /** units right under it that are not among the ones asked about */
            children: Schema.Number,
            usage: Schema.Array(
              Schema.Struct({
                kind: Schema.String,
                label: Schema.String,
                count: Schema.Number,
                /** whether anything the reader can do makes it go away */
                clearable: Schema.Boolean,
                examples: Schema.Array(Schema.String),
                target,
              }),
            ),
          }),
        ),
      }),
      error: [NodeNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  // The units taken out of the structure, and the way back for one of them.
  // Nothing is ever dropped: closed rounds and withdrawn grants still name a
  // unit long after it has left the tree.
  .add(
    HttpApiEndpoint.post('deleteNodes', '/org/deleted-nodes', {
      payload: Schema.Struct({ nodeIds }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [NodeNotFound, NodeIsRoot, NodeHasChildren, AccessDenied, NodeConflict, NodeInUse],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('listDeletedNodes', '/org/deleted-nodes', {
      query: Schema.Struct(numberedPageQuery),
      success: numberedPageOf(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          orgTypeId: Schema.String,
          /** the units it stood under, from the root down */
          above: Schema.Array(Schema.String),
          /** the unit it stood right under is in the bin too, and comes back first */
          parentDeleted: Schema.Boolean,
          deletedAt: Schema.String,
        }),
      ),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.put('restoreNode', '/org/deleted-nodes/:nodeId/status', {
      params: Schema.Struct({ nodeId: uuidInput }),
      payload: Schema.Struct({ status: Schema.Literal('active') }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        NodeNotFound,
        NodeParentDeleted,
        RuleViolation,
        AccessDenied,
        NodeConflict,
        NodeInUse,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // the structure as a spreadsheet, or one unit and what is under it
    HttpApiEndpoint.post('exportStructure', '/org/exports', {
      payload: Schema.Struct({ nodeId: Schema.optional(uuidInput) }),
      success: HttpApiSchema.StreamUint8Array(),
      error: [NodeNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('listTypes', '/org/types', {
      success: Schema.Struct({ types: Schema.Array(orgType) }),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('createType', '/org/types', {
      payload: Schema.Struct({
        name: typeName,
        sortOrder: Schema.optional(sortOrder),
        /** the kinds it may stand under: without one, no unit of it can be made */
        parentTypeIds: Schema.optional(Schema.Array(uuidInput).check(Schema.isMaxLength(100))),
      }),
      success: Schema.Struct({ type: orgType }),
      error: [TypeNotFound, AccessDenied, TypeConflict, TypeInUse],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.patch('updateType', '/org/types/:typeId', {
      params: Schema.Struct({ typeId: uuidInput }),
      payload: changed({ name: Schema.optional(typeName), sortOrder: Schema.optional(sortOrder) }, [
        'name',
        'sortOrder',
      ]),
      success: Schema.Struct({ type: orgType }),
      error: [TypeNotFound, AccessDenied, TypeConflict, TypeInUse],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.delete('deleteType', '/org/types/:typeId', {
      params: Schema.Struct({ typeId: uuidInput }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [TypeNotFound, TypeInUse, AccessDenied, TypeConflict],
    }).middleware(Authenticated),
  )
  .add(
    // where else a kind is named: the people who may stand at one, the roles
    // held over one. Each is said by the plugin that owns the rule.
    HttpApiEndpoint.get('getTypeUsage', '/org/types/:typeId/usage', {
      params: Schema.Struct({ typeId: uuidInput }),
      success: Schema.Struct({
        /** how many units are of it, for whoever may delete it; null for anybody else */
        units: Schema.NullOr(Schema.Struct({ standing: Schema.Number, binned: Schema.Number })),
        usage: Schema.Array(
          Schema.Struct({
            kind: Schema.String,
            label: Schema.String,
            /** how many of the rules name this kind, which keeps it */
            held: Schema.Number,
            /** what stands in the way of deleting it, said with that number */
            blocking: Schema.String,
            /** null where the reader may not read them */
            items: Schema.NullOr(
              Schema.Array(
                Schema.Struct({ id: Schema.String, name: Schema.String, holds: Schema.Boolean }),
              ),
            ),
            target,
          }),
        ),
      }),
      error: [TypeNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('listRules', '/org/type-rules', {
      success: Schema.Struct({ rules: Schema.Array(orgRule) }),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // every change of one saving together, or none. A pair already as asked
    // for is no change, so a request sent twice converges.
    HttpApiEndpoint.patch('changeRules', '/org/type-rules', {
      payload: Schema.Struct({ allow: rulesInput, forbid: rulesInput }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        RuleInvalid,
        TypeNotFound,
        RuleCycle,
        RuleInUse,
        AccessDenied,
        TypeConflict,
        TypeInUse,
      ],
    }).middleware(Authenticated),
  )
