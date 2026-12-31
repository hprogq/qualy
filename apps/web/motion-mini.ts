// What `motion/mini` is made of, file by file: the small half of the motion
// library, which hands what moves to the browser. Every file of it leans only on
// others among them, so that a page that is brought in with it does not carry
// the forty kilobytes the rest of the library is (chunk-pools.ts).
//
// A version of the library that puts something else among them sends the pages
// that use it over what they were measured at (document-budget.ts), and the
// build says so.

const MINI = new Set(
  Object.entries({
    'motion/dist/es': ['mini'],
    'framer-motion/dist/es': [
      'dom-mini',
      'animation/animators/waapi/animate-elements',
      'animation/animators/waapi/animate-style',
    ],
    'motion-utils/dist/es': [
      'easing/utils/is-bezier-definition',
      'errors',
      'global-config',
      'memo',
      'noop',
      'time-conversion',
    ],
    'motion-dom/dist/es': [
      'animation/GroupAnimation',
      'animation/GroupAnimationWithThen',
      'animation/NativeAnimation',
      'animation/generators/utils/is-generator',
      'animation/keyframes/get-final',
      'animation/keyframes/utils/apply-px-defaults',
      'animation/keyframes/utils/fill-wildcards',
      'animation/utils/WithPromise',
      'animation/utils/active-animations',
      'animation/utils/get-value-transition',
      'animation/utils/notify-inspector',
      'animation/utils/resolve-transition',
      'animation/waapi/easing/cubic-bezier',
      'animation/waapi/easing/map-easing',
      'animation/waapi/easing/supported',
      'animation/waapi/start-waapi-animation',
      'animation/waapi/utils/apply-generator',
      'animation/waapi/utils/linear',
      'animation/waapi/utils/px-values',
      'frameloop/frame-data',
      'frameloop/sync-time',
      'render/dom/is-css-var',
      'render/dom/style-computed',
      'render/dom/style-set',
      'scope/active',
      'utils/border-radius',
      'utils/resolve-elements',
      'utils/supports/flags',
      'utils/supports/linear-easing',
      'utils/supports/memo',
      'utils/supports/scroll-timeline',
    ],
  }).flatMap(([where, files]) => files.map((file) => `${where}/${file}.mjs`)),
)

const PACKAGES = '/node_modules/'

export const ofMotionMini = (id: string): boolean => {
  const path = id.replaceAll('\\', '/')
  const at = path.lastIndexOf(PACKAGES)
  return at !== -1 && MINI.has(path.slice(at + PACKAGES.length))
}
