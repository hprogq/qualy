// Who may see a surface. An explicit union rather than optional flags: a
// registration that forgets to say is a compile error, never an accidental
// public page. This is a discovery and experience boundary only — the api
// authorizes every request regardless of what the manifest showed.
export type UiVisibility =
  | { kind: 'public' }
  | { kind: 'authenticated' }
  | { kind: 'permission'; code: string }
  /** at the deployment's own address, where no institution is, and nowhere else */
  | { kind: 'entrance' }

export const PUBLIC: UiVisibility = { kind: 'public' }
export const AUTHENTICATED: UiVisibility = { kind: 'authenticated' }
export const ENTRANCE: UiVisibility = { kind: 'entrance' }
export const permissionOf = (code: string): UiVisibility => ({ kind: 'permission', code })

// what the registry knows about the viewer when projecting the manifest
export interface ViewerAccess {
  authenticated: boolean
  permissions: ReadonlySet<string>
  /** they are at the deployment's own address, where everything else has yet to begin */
  entrance?: boolean
}

export const isVisibleTo = (visibility: UiVisibility, viewer: ViewerAccess): boolean => {
  if (viewer.entrance === true) return visibility.kind === 'entrance'
  switch (visibility.kind) {
    case 'entrance':
      return false
    case 'public':
      return true
    case 'authenticated':
      return viewer.authenticated
    case 'permission':
      return viewer.authenticated && viewer.permissions.has(visibility.code)
  }
}
