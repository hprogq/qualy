/**
 * An id nothing else has, for what a page names before the server knows of it:
 * one press of a button, say, however often it arrives.
 *
 * A page that was not reached over https, by the address of a machine on the
 * local network for example, has no `randomUUID`; what it is made of it has.
 */
export const newId = (): string => {
  if ('randomUUID' in crypto) return crypto.randomUUID()
  const bytes = (crypto as Crypto).getRandomValues(new Uint8Array(16))
  // a random one, of the fourth kind
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const signs = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return signs.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
}
