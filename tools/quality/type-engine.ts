import path from 'node:path'

// The type gates (typecheck, the component check, type-aware lint) run on
// tsrs, the Rust port of TypeScript 7, in the Effect-patched build that
// @effect/tsgo ships, so the Effect rules report there too. The editor and
// the formula toolchain keep the patched tsc that `prepare` installs.
//
// Pinned to a build this @effect/tsgo ships rather than left to pick the
// newest it knows: a dependency bump must not change the gate's compiler
// without saying so. Move it together with @effect/tsgo (and the oxlint it
// supports, see docs/notes/tooling.md).
export const TSRS_VERSION = '7.1.0-rc.3'

export const EFFECT_TSGO = path.resolve('node_modules/.bin/effect-tsgo')

/** the compiler and the arguments that select it, before a program's own */
export const TYPE_CHECKER = [EFFECT_TSGO, `tsrs@${TSRS_VERSION}`] as const
