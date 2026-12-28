/**
 * What a plugin brings the sandbox: the default export of its `./sandbox`.
 *
 * That export is all the sandbox ever loads of a plugin, and nothing in the
 * server loads it. A plugin that has one is one that is selected in the
 * assembly; there is nothing to register.
 */

export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json }

/**
 * Something the plugin can work out and the server must not: one request in,
 * one answer out. It runs in a process of its own, which is thrown away with
 * whatever it was doing when it does not come back in time or takes more
 * memory than there is. No other plugin's tool runs there, so one that has a
 * thousand things to do keeps nobody waiting for another.
 */
export type SandboxTool = (request: Json) => Json | Promise<Json>

/** a language server, and what it is started with */
export interface LanguageServer {
  /**
   * Done once while the sandbox starts, in a directory all conversations
   * share: whatever takes a while and is the same for everybody.
   */
  readonly prepare?: (shared: string) => Promise<void>
  /** `about` is what the caller knows of the text and the text does not say */
  readonly conversation: (about: Json, shared: string) => LanguageConversation
}

/** one text and one server of its own */
export interface LanguageConversation {
  /** the program, speaking the language server protocol over its standard streams */
  readonly command: string
  readonly args: readonly string[]
  /** what it may take beside its own code; one that wants more fails, and the next is a fresh one */
  readonly memoryMb: number
  /** its whole environment */
  readonly env: Readonly<Record<string, string>>
  /** what the protocol calls the language */
  readonly language: string
  /** where the text is, in a directory made for it */
  readonly document: string
  /** the files around it, by their path in that directory */
  readonly files: Readonly<Record<string, string>>
  /** the server's words as people should read them */
  readonly say?: (words: string) => string
  /** the text it laid out as people should have it */
  readonly laidOut?: (text: string) => string
}

/** what a tool is given, where the usual does not suit it */
export interface ToolProcess {
  /** heap, in megabytes; what it takes beside that the machine's own limit sees to */
  readonly memoryMb?: number
  /** requests that may wait for the one it is at; more are turned away */
  readonly waiting?: number
}

export interface SandboxModule {
  readonly tool?: () => Promise<SandboxTool>
  readonly toolProcess?: ToolProcess
  /** null where this machine has no such server */
  readonly languageServer?: () => Promise<LanguageServer | null>
}
