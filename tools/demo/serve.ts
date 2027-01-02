// The product over the demonstration's database, for the part of it that only
// the running product makes (served.ts). Started by make.ts; ends on SIGTERM.
//
//   node tools/demo/serve.ts <port>

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { startQualyServer } from '../lib/qualy-server.ts'
import { DEMO_TENANT } from './accounts.ts'
import { DEMO_STORAGE_ROOT } from './runtime.ts'
import { demoUrl } from './target.ts'

const port = Number(process.argv[2])
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-demo-serve-'))
const socket = path.join(folder, 'sandbox.sock')
const sandbox = spawn(process.execPath, ['apps/sandbox/src/main.ts'], {
  stdio: 'inherit',
  env: { PATH: process.env.PATH, HOME: process.env.HOME, QUALY_SANDBOX_SOCKET: socket },
})
const server = startQualyServer({
  port,
  mode: 'development',
  envFile: false,
  onLine: (line) => console.log(line),
  env: {
    ...process.env,
    DATABASE_URL: demoUrl(),
    QUALY_SANDBOX_SOCKET: socket,
    QUALY_STORAGE_DEFAULT_BACKEND: 'local',
    QUALY_STORAGE_LOCAL_ROOT: path.resolve(DEMO_STORAGE_ROOT),
    QUALY_PUBLIC_URL: `http://localhost:${port}`,
    QUALY_TENANT: DEMO_TENANT,
    QUALY_DEMO_ACCOUNTS: '',
    // nothing here is mailed, and nothing in it is about anybody
    QUALY_MAIL_RESEND_API_KEY: 're_demo_sends_nothing',
    QUALY_LLM_MADE_UP_DATA: 'true',
  },
})
const end = async () => {
  await server.stop().catch(() => undefined)
  sandbox.kill('SIGTERM')
  fs.rmSync(folder, { recursive: true, force: true })
  process.exit(0)
}
process.on('SIGTERM', () => void end())
process.on('SIGINT', () => void end())
await server.waitUntilReady()
console.log('served')
