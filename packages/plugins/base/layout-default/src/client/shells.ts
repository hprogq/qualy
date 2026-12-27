'use client'
// The application shells, served from one module.
//
// The runtime fetches every layout a manifest names before it draws, and a
// signed-in manifest names the app, workspace and account shells. Behind three
// dynamic imports the bundler split what they share by which of them reaches
// it, into chunks that arrive together anyway. One module is one entry, so what
// they share pools as one. The blank shell stays apart: the sign-in page draws
// it and none of these.
export { default as AppShell } from './AppShell.tsx'
export { default as WorkspaceShell } from './WorkspaceShell.tsx'
export { default as AccountShell } from './AccountShell.tsx'
