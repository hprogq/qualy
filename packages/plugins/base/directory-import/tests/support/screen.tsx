import { renderScreen as render, withDocumentContext } from '@qualy/testkit/browser'
// the host's stylesheet, because a screen asserted unstyled is a screen
// nobody sees; it is the product's one stylesheet wherever a screen renders
import '../../../../../../apps/web/src/app.css'

// This package's own use of the testkit: this plugin's catalogs and nobody
// else's, so a test here is a test of this plugin's screens.

export {
  addressNow,
  apiError,
  emptyManifest,
  fakeClient,
  type FakeClient,
  type FakeManifest,
} from '@qualy/testkit/browser'

/** the tenant's words settings gives every page, as a tenant that never renamed them has them */
const terms = { 'settings/terms': { 'auth/business-number': '学工号' } }

export const renderScreen = (options: Parameters<typeof render>[0]) =>
  render({ ...options, client: withDocumentContext(options.client, terms) })
