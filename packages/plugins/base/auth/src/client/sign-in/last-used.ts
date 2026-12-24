import {
  RECENT_LOGIN_METHOD_COOKIE,
  RECENT_LOGIN_METHOD_MAX_AGE,
  recentLoginMethod,
} from '@qualy/auth-contract/recent-method'

// The way in this browser was last let through by, remembered on it.

export const lastUsed = (): string | null => {
  try {
    return recentLoginMethod(document.cookie)
  } catch {
    return null
  }
}

export const markUsed = (code: string) => {
  try {
    document.cookie = `${RECENT_LOGIN_METHOD_COOKIE}=${encodeURIComponent(code)}; Path=/; SameSite=Lax; Max-Age=${RECENT_LOGIN_METHOD_MAX_AGE}${location.protocol === 'https:' ? '; Secure' : ''}`
  } catch {
    // a browser that keeps nothing simply marks nothing
  }
}
