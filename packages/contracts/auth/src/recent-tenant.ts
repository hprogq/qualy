/** the tenant last chosen in this browser, by its address: a preference, never a credential */
export const RECENT_TENANT_COOKIE = 'qualy_tenant'
export const RECENT_TENANT_MAX_AGE = 15_552_000

/** as it was written down; whoever reads it matches it against the ones there are */
export const recentTenant = (header: string | undefined): string | null => {
  const value = (header ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${RECENT_TENANT_COOKIE}=`))
    ?.slice(RECENT_TENANT_COOKIE.length + 1)
  if (!value || value.length > 768) return null
  try {
    return new URL(decodeURIComponent(value)).origin
  } catch {
    return null
  }
}
