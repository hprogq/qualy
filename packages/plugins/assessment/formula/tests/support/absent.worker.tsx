import { serveCompiler } from '@qualy/plugin-assessment-formula/language/worker'

serveCompiler(() => Promise.reject(new Error('on purpose: its files are gone')))
