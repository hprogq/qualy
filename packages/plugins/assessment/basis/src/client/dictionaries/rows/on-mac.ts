/** whether the keys of the machine at hand go by ⌘ */
export const onMac = (): boolean =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/u.test(navigator.platform)
