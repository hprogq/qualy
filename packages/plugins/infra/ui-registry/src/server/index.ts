import { Effect, Layer } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { Api } from '@qualy/api-kit/plugin'
import { Places } from '@qualy/auth-contract/place'
import { CurrentViewer } from '@qualy/auth-contract/session'
import { appApiGroup } from '@qualy/app-contract'
import { requestLocale } from '@qualy/api-kit/locale'
import { layer as manifestLayer } from './manifest.ts'
import { DocumentContext } from '../document-context.ts'
import { Entrances } from '../entrance.ts'
import { UiManifest } from '../service.ts'
import { Ui } from './registry.ts'

// The registry as a layer: a projection over declarations, plus the one live
// service it genuinely needs.

export { UiAuthorizer, denyAll } from './authorizer.ts'
export { Ui, registerSurfaces } from './registry.ts'
export { UiManifest, type Manifest } from '../service.ts'

// The registry arrives from the prepare phase, already populated: pages are
// declarations the assembler collected before any service existed, so this
// service only projects them per request.
export const layer: Layer.Layer<UiManifest, never, Ui> = manifestLayer

const local = Api.local(appApiGroup)

export const appApiHandlers = HttpApiBuilder.group(local, 'app', (handlers) =>
  handlers.handle(
    'getManifest',
    Effect.fn('app.getManifest.handler')(function* () {
      const manifest = yield* UiManifest
      // an absent principal is a viewer who sees the public surfaces, not a
      // caller to refuse
      const viewer = yield* CurrentViewer
      const locale = yield* requestLocale
      // a session is one of the institution whose address this is, so only of
      // somebody without one is it asked where they are
      const place = viewer.principal === undefined ? yield* (yield* Places).here : undefined
      const built = yield* manifest.build(viewer.principal, locale, place)
      const documentContext = yield* DocumentContext
      const first = yield* (yield* Entrances).of(viewer.principal)
      return {
        ...built,
        // a page they are not shown is no page to be sent to
        ...(first !== null && built.pages.some(({ id }) => id === first) ? { first } : {}),
        context: yield* documentContext.of({ principal: viewer.principal, locale }),
      }
    }),
  ),
)
