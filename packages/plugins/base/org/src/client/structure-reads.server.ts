import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { readApiExit } from '@qualy/web-rsc/request'
import { orgApi } from './api.ts'
import { WHOLE } from './reads.ts'

/**
 * What every page of the organization is drawn from: the units, their kinds,
 * the rules between those and how many people stand where. The headcounts are
 * a grant of their own: refused, they are the page's to leave out.
 */
export const structureReads = () => {
  const tree = queryKeyOf('org', 'getTree', WHOLE)
  const types = queryKeyOf('org', 'listTypes', undefined)
  const rules = queryKeyOf('org', 'listRules', undefined)
  const headcounts = queryKeyOf('identity', 'getHeadcounts', undefined)
  return [
    { key: tree, exit: readApiExit(orgApi, (client) => client.org.getTree(WHOLE), { key: tree }) },
    { key: types, exit: readApiExit(orgApi, (client) => client.org.listTypes(), { key: types }) },
    { key: rules, exit: readApiExit(orgApi, (client) => client.org.listRules(), { key: rules }) },
    {
      key: headcounts,
      exit: readApiExit(orgApi, (client) => client.identity.getHeadcounts(), { key: headcounts }),
    },
  ]
}
