import { HttpServerResponse } from 'effect/http'

/** how long the longer side of a page is where nobody says otherwise, in pixels */
export const SIDE = 1_200

/** a page as it looks, from a jpeg in base64: a file never changes, and the browser keeps it */
export const pictureResponse = (jpeg: string) =>
  HttpServerResponse.uint8Array(new Uint8Array(Buffer.from(jpeg, 'base64')), {
    contentType: 'image/jpeg',
    headers: {
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, max-age=604800, immutable',
    },
  })
