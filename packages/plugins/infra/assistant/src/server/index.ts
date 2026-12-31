import { Layer } from 'effect'
import { Plugin } from '@qualy/plugin-kit'
import { AbilityDeclarations } from '../capability.ts'
import { Conversations, makeConversations } from './conversations.ts'

export { config } from './config.ts'
export { Conversations } from './conversations.ts'
export { placesProvider } from './here.ts'
export { materialsProvider } from './materials.ts'

/** the assistant, over every ability this product was assembled with */
export const provider = Plugin.provideExtension(AbilityDeclarations, {
  compile: (declared) =>
    Layer.effect(Conversations, makeConversations(declared.map(({ value }) => value))),
})
