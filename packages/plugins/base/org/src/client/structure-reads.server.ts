import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { readApiExit } from '@qualy/web-rsc/request'
import { orgApi } from './api.ts'
import { WHOLE } from './reads.ts'

/** the units, with how they stand to each other */
export const treeRead = () => {
  const key = queryKeyOf('org', 'getTree', WHOLE)
  return { key, exit: readApiExit(orgApi, (client) => client.org.getTree(WHOLE), { key }) }
}

/** the kinds of units there are */
export const typesRead = () => {
  const key = queryKeyOf('org', 'listTypes', undefined)
  return { key, exit: readApiExit(orgApi, (client) => client.org.listTypes(), { key }) }
}

/**
 * What every page of the organization is drawn from: the units, their kinds,
 * the rules between those and how many people stand where. The headcounts are
 * a grant of their own: refused, they are the page's to leave out.
 */
export const structureReads = () => {
  const rules = queryKeyOf('org', 'listRules', undefined)
  const headcounts = queryKeyOf('identity', 'getHeadcounts', undefined)
  return [
    treeRead(),
    typesRead(),
    { key: rules, exit: readApiExit(orgApi, (client) => client.org.listRules(), { key: rules }) },
    {
      key: headcounts,
      exit: readApiExit(orgApi, (client) => client.identity.getHeadcounts(), { key: headcounts }),
    },
  ]
}
