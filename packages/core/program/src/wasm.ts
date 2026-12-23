// WebAssembly as both sides have it. Typed here because node's types leave it
// out and the dom's are not there on the server, and a global declaration of
// our own would collide with the dom's in the browser's half.

export interface WasmModule {
  readonly __wasmModule?: never
}

interface WebAssemblyApi {
  readonly Module: new (bytes: Uint8Array) => WasmModule
  readonly Instance: new (
    module: WasmModule,
    imports: Readonly<Record<string, never>>,
  ) => { readonly exports: Readonly<Record<string, unknown>> }
  readonly RuntimeError: new (message?: string) => Error
  readonly validate: (bytes: Uint8Array) => boolean
}

export const wasm = (): WebAssemblyApi =>
  (globalThis as unknown as { readonly WebAssembly: WebAssemblyApi }).WebAssembly
