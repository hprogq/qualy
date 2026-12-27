# Upstream issue draft — MikroORM

Found on 2026-12-27 with 7.2.15. Fields mirror the issue form.

What depends on it here: `tools/tests/query-aliases.test.ts` refuses the shape over the source, and
the aliases that had it are renamed (`parent` became `above`). Once it is fixed upstream the gate can
go; the aliases may stay as they are.

---

## Add a title

Kysely plugin: selecting a column named `<alias>_<field>` of another table overwrites that field

---

## Describe the bug

With `columnNamingStrategy: 'property'`, `MikroTransformer` maps the columns of a result back to
property names through a map that also holds `<alias>_<fieldName>` for every aliased table
(`buildFieldToPropertyMap`, `packages/sql/src/plugin/transformer.ts:1180`). A real column of another
table can have that very name. It is then taken for the aliased table's field, renamed to that
field's property and written over the value that was there.

The common case is a self-join on a parent: the child's own `parent_id` is `parent` + `_` + `id`, so
it is mapped to `id` and replaces the child's id. Nothing fails, and the result holds a valid id of
the wrong row.

## Reproduction

```ts
// node: { id, name, parentId -> parent_id }, one root and one child of it
const rows = await em
  .getKysely({ tableNamingStrategy: 'entity', columnNamingStrategy: 'property' })
  .selectFrom('Node as n')
  .leftJoin('Node as parent', 'parent.id', 'n.parentId')
  .select(['n.id', 'n.name', 'n.parentId', 'parent.name as parentName'])
  .where('n.name', '=', 'child')
  .execute()
```

The statement is right: `select "n"."id", "n"."name", "n"."parent_id", ...`.

- Expected: `[{ id: <child>, name: 'child', parentId: <root>, parentName: 'root' }]`
- Actual: `[{ id: <root>, name: 'child', parentName: 'root' }]`

Renaming the alias to anything that makes no column name with a field (`above`) gives the expected row.

## Suggested fix

`transformRow` walks the map and renames whatever key it finds. An exact field name of a table in the
query should win over a composed `<alias>_<field>`: build the composed keys only where no entity in
the query has a column of that name, or keep them apart and consult them only for keys no plain field
name matches. Both `buildFieldToPropertyMap` and `buildRelationFieldMap` compose names this way.

## Versions

`@mikro-orm/core`, `@mikro-orm/sql`, `@mikro-orm/postgresql` 7.2.15, PostgreSQL 18.6, Node 26.
