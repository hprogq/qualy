import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { framed, unframer } from '../../src/server/language/frames.ts'

// A language server that says of itself what a test wants to know, and does
// what the first line of the text tells it to.

interface Message {
  readonly id?: number
  readonly method?: string
  readonly params: {
    readonly textDocument?: { readonly uri: string; readonly text?: string }
    readonly contentChanges?: readonly { readonly text: string }[]
    readonly position?: { readonly line: number; readonly character: number }
    readonly newName?: string
  }
}

// as they do: what is on the disk is read before anything is told
let text = fs.readFileSync('here/text.txt', 'utf8')
const started = Date.now()

/** what linux lets it take, in bytes */
const allowance = (): number | undefined =>
  process.platform === 'linux'
    ? Number(/Max data size\s+(\d+)/.exec(fs.readFileSync('/proc/self/limits', 'utf8'))?.[1])
    : undefined

const range = (line: number, from: number, to: number) => ({
  start: { line, character: from },
  end: { line, character: to },
})

const answer = ({ method, params }: Message): unknown => {
  const uri = params.textDocument?.uri ?? ''
  const elsewhere = uri.replace('text.txt', 'about.json')
  switch (method) {
    case 'initialize':
      return { capabilities: {} }
    case 'textDocument/completion':
      return {
        items: [
          { label: 'round', kind: 2, detail: '(places : Int) -> @far.Decimal' },
          { label: 'old', kind: 2, tags: [1] },
          { label: 'older', kind: 2, deprecated: true },
          {
            label: 'if',
            kind: 15,
            insertTextFormat: 2,
            documentation: { kind: 'markdown', value: ' of @far.Things ' },
            textEdit: { newText: 'if ${1} {}', range: range(1, 2, 4) },
            sortText: 'z',
          },
        ],
      }
    case 'textDocument/hover':
      if (text.startsWith('about me')) {
        const about = fs.readFileSync(new URL('./about.json', uri), 'utf8')
        const env = Object.keys(process.env)
        return { contents: JSON.stringify({ started, about, env, text, allowance: allowance() }) }
      }
      return text.startsWith('blank')
        ? null
        : {
            contents: [{ language: 'plain', value: 'a @far.Decimal' }, 'and more'],
            range: range(params.position!.line, 3, 7),
          }
    case 'textDocument/signatureHelp':
      return {
        signatures: [
          {
            label: 'f(a : @far.Decimal, b : @far.Date) -> @far.Decimal',
            parameters: [{ label: [2, 18] }, { label: 'b : @far.Date' }],
          },
        ],
        activeSignature: 0,
        activeParameter: 1,
      }
    case 'textDocument/definition':
      return text.startsWith('elsewhere')
        ? [{ uri: elsewhere, range: range(0, 0, 1) }]
        : [{ uri, range: range(4, 1, 2) }]
    case 'textDocument/rename':
      return {
        changes: {
          [uri]: [{ range: range(0, 0, 3), newText: params.newName }],
          ...(text.startsWith('elsewhere')
            ? { [elsewhere]: [{ range: range(0, 0, 3), newText: params.newName }] }
            : {}),
        },
      }
    case 'textDocument/formatting':
      return [
        { range: range(0, 0, 0), newText: '---\n' },
        { range: range(1, 0, 4), newText: '' },
        { range: range(2, 3, 3), newText: '!' },
      ]
    default:
      return undefined
  }
}

const send = (message: object) => process.stdout.write(framed({ jsonrpc: '2.0', ...message }))

const hear = unframer((received) => {
  const message = received as Message
  // the answer to what it asked itself
  if (message.method === undefined) return
  text = message.params.textDocument?.text ?? message.params.contentChanges?.[0]?.text ?? text
  if (message.id === undefined) return
  if (message.method === 'textDocument/hover') {
    if (text.startsWith('crash')) process.exit(1)
    if (text.startsWith('hang')) return
    if (text.startsWith('gibberish'))
      return void process.stdout.write('no frame at all'.repeat(200))
    if (text.startsWith('start another')) {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        stdio: 'ignore',
      })
      send({ id: message.id, result: { contents: String(child.pid) } })
      return
    }
  }
  // what a server may ask of an editor, and wait for
  send({ id: 'mine', method: 'workspace/configuration', params: { items: [{}, {}] } })
  const result = answer(message)
  send(
    result === undefined
      ? { id: message.id, error: { code: -32601, message: 'not supported' } }
      : { id: message.id, result },
  )
})
process.stdin.on('data', hear)
process.stdin.on('end', () => process.exit(0))
