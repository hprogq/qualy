// The application, drawn on a server (docs/adr/0012-rsc-data-mode.md).
//
// Three environments: `rsc` resolves a request's surfaces and renders the
// server components,
// `ssr` draws their answer as html, `client` hydrates it and runs the
// plugins' browser halves.
import * as stylexUnpluginModule from '@stylexjs/unplugin/vite'
import react from '@vitejs/plugin-react'
import rsc, { getPluginApi } from '@vitejs/plugin-rsc'
import { fileURLToPath } from 'node:url'
import { defineConfig, minifySync, parseSync, type Plugin, type PluginOption } from 'vite'
import { QUALY_API_PREFIX } from '@qualy/api-kit'
import {
  qualyEnvironmentModules,
  qualyRelease,
  qualyScriptFunctions,
  qualySurfaceCode,
} from '@qualy/web-build/vite'
import { qualyChunkGraph } from '../../packages/build/web/src/chunk-graph.ts'
import { qualyChunkIdentity } from './chunk-identity.ts'
import { opensWithClientDirective } from '../../packages/build/web/src/client-directive.ts'
import { chunkPools, clientGroupOf } from './chunk-pools.ts'
import { touchStyles } from './touch-styles.ts'
import {
  DOCUMENT_HOST_MODULES,
  documentBootBrotliBudget,
  documentBudgets,
  documentEntryBrotliBudget,
} from './document-budget.ts'
import { qualyMessages } from '@qualy/message-build/vite'

const stylexUnplugin =
  stylexUnpluginModule.default as unknown as (typeof stylexUnpluginModule)['default']['default']

/**
 * A transform that, in the server component environment, leaves client
 * modules alone.
 *
 * There a client module is replaced by a reference to itself; the html
 * renderer and the page compile it where it actually runs. Compiled here as
 * well, its rules named constants nothing in this environment defines. A
 * server component's own module - one that never reaches a browser - is
 * compiled here and nowhere else, so its rules join the stylesheet every
 * document links. Only the browser build writes that shared CSS. If a
 * server build writes it too, StyleX falls back to the font stylesheet.
 *
 * The two builds that only find the client and server references compile
 * nothing either: the rsc plugin cuts every module down to its imports after
 * the transforms, so StyleX's output there was thrown away, and its rules
 * are collected again by the builds that write. In CI that was 8.7s of the
 * 12.8s second scan.
 */
// A build hands the plugin only the modules that import StyleX, by a filter
// the bundler applies itself: of ten thousand modules in the browser build,
// a few hundred. The development server hands it every module, since one
// that has just dropped its StyleX import must still reach the plugin for its
// rules to be withdrawn.
const STYLEX_IMPORT = /['"](?:@stylexjs\/)?stylex['"]/

const serverModulesInServerComponents = (plugin: PluginOption, build: boolean): Plugin[] =>
  [plugin]
    .flat(Infinity as 1)
    .filter((one): one is Plugin => one !== null && typeof one === 'object' && 'name' in one)
    .map((one) => {
      const hook = one.transform
      if (hook === undefined) return one
      const handler = typeof hook === 'function' ? hook : hook.handler
      const transform = function (
        this: { environment?: { name: string; config: Parameters<typeof getPluginApi>[0] } },
        code: string,
        ...rest: unknown[]
      ) {
        const environment = this.environment
        if (environment && getPluginApi(environment.config)?.manager.isScanBuild) return null
        if (environment?.name === 'rsc' && opensWithClientDirective(code)) return null
        return (handler as (...args: unknown[]) => unknown).call(this, code, ...rest)
      }
      const clientOutput = (hook: Plugin['generateBundle'] | Plugin['writeBundle']) => {
        if (hook === undefined) return undefined
        const handler = typeof hook === 'function' ? hook : hook.handler
        const run = function (this: { environment: { name: string } }, ...args: unknown[]) {
          if (this.environment.name === 'client')
            return (handler as (...args: unknown[]) => unknown).apply(this, args)
        }
        return typeof hook === 'function' ? run : { ...hook, handler: run }
      }
      return {
        ...one,
        transform: {
          ...(typeof hook === 'function' ? {} : hook),
          ...(build && {
            filter: {
              ...(typeof hook === 'function' ? {} : hook.filter),
              code: STYLEX_IMPORT,
            },
          }),
          handler: transform,
        },
        generateBundle: clientOutput(one.generateBundle),
        writeBundle: clientOutput(one.writeBundle),
      } as Plugin
    })

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

/** what the first script of a document is made of: a function each, by the file it stands in */
const BOOTSTRAP: Readonly<Record<string, string>> = {
  '/apps/web/src/rsc/early-document.ts': 'prepareDocument',
  '/apps/web/src/rsc/early-presses.ts': 'holdPresses',
  '/packages/web/ui/src/lib/column-widths.ts': 'applyColumnWidths',
  '/packages/web/ui/src/lib/drawn-width.ts': 'settleWidth',
  '/packages/web/ui/src/lib/layout-preference-spec.ts': 'applyLayoutPreferences',
}

// These functions are serialized with toString() into the first-paint
// document script. Embed a compact function string during production builds;
// keep readable sources and development output. The functions must remain
// self-contained.
const compactDocumentBootstrap = (): Plugin => ({
  name: 'qualy:compact-document-bootstrap',
  apply: 'build',
  enforce: 'post',
  transform(code, id) {
    const file = id.split('?', 1)[0]?.replaceAll('\\', '/')
    const name = Object.entries(BOOTSTRAP).find(([at]) => file?.endsWith(at))?.[1]
    if (file === undefined || name === undefined) return null
    const declaration = parseSync(file, code)
      .program.body.map((node) =>
        node.type === 'ExportNamedDeclaration' ? node.declaration : node,
      )
      .find((node) => node?.type === 'FunctionDeclaration' && node.id?.name === name)
    if (!declaration || declaration.type !== 'FunctionDeclaration')
      throw new Error(`Missing bootstrap function ${name}`)
    const result = minifySync(file, code.slice(declaration.start, declaration.end), {
      module: false,
      compress: false,
      mangle: false,
    })
    if (result.errors.length > 0) throw result.errors[0]
    const reference = `${name}.toString()`
    if (!code.includes(reference)) throw new Error(`Missing bootstrap serialization ${name}`)
    return {
      code: code.replace(reference, JSON.stringify(result.code.replace(/;$/, ''))),
      map: null,
    }
  },
})

// Public names identify bytes, never the plugin or component that produced
// them; the entry stylesheet has a role of its own, so StyleX can append its
// rules to the one every page loads. The server's two environments name
// their assets the same way: a file a server half links - the face a
// document preloads - is the browser build's own file of the same bytes, so
// the name a document writes is a name the store serves.
const assetFileNames = (info: { readonly names?: readonly string[] }) =>
  info.names?.includes('entry.css') ? 'assets/s-[hash][extname]' : 'assets/a-[hash][extname]'

// where the api answers while this server runs beside the development backend
const apiOrigin =
  process.env['QUALY_RENDER_API_ORIGIN'] ?? `http://127.0.0.1:${process.env['PORT'] ?? '3000'}`

/**
 * A typeface of an installed package is the same file for as long as its address
 * names the same version. Asked about again at every load, as everything is that is
 * being developed, it came after the first frame in Safari, and the page was set
 * twice.
 */
const installedFonts: Plugin = {
  name: 'qualy-installed-fonts',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      if (/\/node_modules\/.+\.woff2$/.test(request.url ?? '')) {
        response.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        // a copy that may differ by who asks is one Safari asks about again
        response.removeHeader('Vary')
      }
      next()
    })
  },
}

/**
 * A sheet and the script that brings the same sheet share one address while it
 * is being developed, and only what is asked for tells them apart. Nothing in
 * the answer said so: on a reload Safari took the script it had kept for the
 * sheet, drew the page without any colour, and had it again once the scripts
 * ran. So neither is kept, and the answer says what it goes by.
 */
const sheetsNotKept: Plugin = {
  name: 'qualy-sheets-not-kept',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const pathname = request.url?.split('?', 1)[0] ?? ''
      if (pathname.endsWith('.css')) {
        const set = response.setHeader.bind(response)
        // what answers it sets its own, and has the last word otherwise
        response.setHeader = (name, value) =>
          set(name, name.toLowerCase() === 'cache-control' ? 'no-store' : value)
        set('Vary', 'Accept, Origin')
      }
      next()
    })
  },
}

/** Name slow renders even when Vite has not reached the render entry yet. */
const slowDevelopmentRender: Plugin = {
  name: 'qualy:slow-development-render',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const pathname = request.url?.split('?', 1)[0] ?? ''
      const flight = pathname.endsWith('.rsc') || pathname === '/.manifest'
      const document = request.headers.accept?.includes('text/html') === true
      if (!flight && !document) return next()
      const kind = flight ? 'RSC navigation' : 'HTML document'
      const started = performance.now()
      let reported = false
      const timer = setTimeout(() => {
        if (response.headersSent) return
        reported = true
        // Paths and search parameters may name a person or carry a ticket.
        server.config.logger.info(`still waiting for ${kind} response headers (2.5s)`)
      }, 2_500)
      response.once('close', () => {
        clearTimeout(timer)
        if (reported)
          server.config.logger.info(
            `${kind} ${response.writableFinished ? `answered ${response.statusCode}` : 'cancelled'} after ${Math.round(performance.now() - started)}ms`,
          )
      })
      next()
    })
  },
}

export default defineConfig(({ command, mode }) => ({
  envDir: false,
  cacheDir: 'node_modules/.vite-rsc',
  plugins: [
    qualyRelease(),
    qualyEnvironmentModules(),
    qualyScriptFunctions(),
    qualyMessages({ documentLocaleModule: '@qualy/web-rsc/document-locale' }),
    slowDevelopmentRender,
    installedFonts,
    sheetsNotKept,
    // StyleX wherever components are drawn: a client component in the html
    // renderer and the page, a server component in its own environment
    ...serverModulesInServerComponents(
      stylexUnplugin({
        useCSSLayers: true,
        dev: mode !== 'production',
        devMode: 'full',
        runtimeInjection: false,
        unstable_moduleResolution: { type: 'commonJS', rootDir: repoRoot },
        // Into the stylesheet every document links: left to the plugin, the
        // rules went to whichever stylesheet came first, one page's lazy one,
        // and every other page drew unstyled.
        cssInjectionTarget: (file) => /(^|[\\/])s-[^\\/]*\.css$/.test(file),
        lightningcssOptions: { minify: mode === 'production', visitor: touchStyles },
      }),
      command === 'build',
    ),
    react(),
    compactDocumentBootstrap(),
    rsc({
      entries: {
        rsc: './src/rsc/entry.rsc.tsx',
        ssr: './src/rsc/entry.ssr.tsx',
        client: './src/rsc/entry.browser.tsx',
      },
      clientChunks: clientGroupOf,
    }),
    qualyChunkIdentity(repoRoot),
    // The browser's half fails here, rather than in a visitor's browser,
    // when its chunks import one another or a document grows past what it
    // was measured at (chunk-graph.ts).
    {
      ...qualyChunkGraph({
        root: repoRoot,
        bootBudget: 2 * 1024 * 1024,
        entryBrotliBudget: documentEntryBrotliBudget,
        bootBrotliBudget: documentBootBrotliBudget,
        screens: documentBudgets,
        hostModules: DOCUMENT_HOST_MODULES,
      }),
      applyToEnvironment: (environment) => environment.name === 'client',
    },
    // which of the files it wrote each page needs, for the server that draws them
    {
      ...qualySurfaceCode({ into: fileURLToPath(new URL('./dist-rsc/rsc', import.meta.url)) }),
      applyToEnvironment: (environment) => environment.name === 'client',
    },
  ],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  build: {
    sourcemap: 'hidden',
  },
  // each environment's output under this build's own directory: the plugin
  // names them per environment, and left to it they land beside the page
  // build's own output
  //
  // A build's two server halves carry every package they run, so the image
  // that serves them needs their files and nothing from node_modules: the
  // executable code a server runs is fixed with the image it ships in, never
  // resolved from a tree beside it. A development server keeps them external,
  // where the optimizer handles them.
  environments: {
    rsc: {
      build: { outDir: 'dist-rsc/rsc', rollupOptions: { output: { assetFileNames } } },
      ...(command === 'build' ? { resolve: { noExternal: true } } : {}),
    },
    ssr: {
      // Every document needs this module. Keep speculative work on the
      // server's shared graph; warming all surfaces delays the first page.
      ...(command === 'serve'
        ? { dev: { warmup: ['./src/rsc/Document.tsx'], preTransformRequests: true } }
        : {}),
      build: { outDir: 'dist-rsc/ssr', rollupOptions: { output: { assetFileNames } } },
      ...(command === 'build' ? { resolve: { noExternal: true } } : {}),
      // These packages export hundreds of modules from their entry points.
      // Bundle them in the HTML renderer's own optimizer (not the React
      // server environment) instead of transforming each file on first view.
      optimizeDeps: {
        include: [
          'lucide-react',
          '@qualy/ui > @mantine/core',
          '@qualy/ui > @mantine/dates',
          '@qualy/ui > @mantine/hooks',
        ],
      },
    },
    client: {
      build: {
        outDir: 'dist-rsc/client',
        rollupOptions: {
          output: {
            // Public names identify bytes, never the plugin or component
            // that produced them. The entry stylesheet has a role of its
            // own so StyleX can append its rules to the one every page loads.
            entryFileNames: 'assets/e-[hash].js',
            chunkFileNames: 'assets/c-[hash].js',
            assetFileNames,
            codeSplitting: chunkPools,
          },
        },
      },
      optimizeDeps: {
        entries: ['src/rsc/entry.browser.tsx'],
        // Loaded by the router's Flight references, outside static imports.
        include: ['react-router/internal/react-server-client'],
      },
    },
  },
  worker: {
    format: 'es',
    plugins: () => [qualyScriptFunctions()],
    rollupOptions: {
      output: {
        entryFileNames: 'assets/w-[hash].js',
        chunkFileNames: 'assets/w-[hash].js',
        assetFileNames: 'assets/a-[hash][extname]',
      },
    },
  },
  server: {
    // beyond this machine: a phone on the same network, a tunnel
    host: true,
    port: 5180,
    strictPort: true,
    proxy: {
      [QUALY_API_PREFIX]: { target: apiOrigin, ws: true },
      '/health': { target: apiOrigin },
    },
    // It listens beyond this machine, so what it reads is what whoever
    // reaches it can read: the application, the workspace packages and the
    // installed dependencies, and none of the secrets or dumps that may sit
    // among them (tools/tests/dev-server-files.test.ts).
    fs: {
      allow: [`${repoRoot}apps/web`, `${repoRoot}packages`, `${repoRoot}node_modules`],
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,cer,der}',
        '.npmrc',
        '.yarnrc.yml',
        '**/.git/**',
        '**/*.env',
        '**/*.dump',
      ],
    },
  },
}))
