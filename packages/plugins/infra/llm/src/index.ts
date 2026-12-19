import { Layer } from 'effect'
import { FetchHttpClient } from 'effect/http'
import { Plugin } from '@qualy/plugin-kit'
import { Db } from '@qualy/plugin-database/plugin'
import { entities } from './db/entities.ts'
import { config } from './server/config.ts'
import { serviceLayer, sweepLayer } from './server/service.ts'

// The model gateway as a description: the ledger and the tenant switch it
// keeps, and the one service business plugins reach a model through.
//
// Which business work uses a model is not here. The gateway knows a purpose
// only as the word a caller passed, and a kind of data only as the class the
// caller declared; what a rule document or a submission is belongs to the
// plugin that asked.

const plugin = Plugin.define(
  '@qualy/plugin-llm',
  { dependsOn: ['@qualy/plugin-database'], config },
  Db.entities([...entities]),
  Plugin.layer(Layer.merge(serviceLayer.pipe(Layer.provide(FetchHttpClient.layer)), sweepLayer)),
)

export default plugin
