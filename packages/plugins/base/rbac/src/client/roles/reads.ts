// What the page of roles asks for, the same on the server and in the browser.

/** how many of a role's holders are listed at a time */
export const HOLDERS = 50

export const holdersRead = (roleId: string, page = 1, search = '') => ({
  query: {
    roleId,
    page: String(page),
    limit: String(HOLDERS),
    ...(search === '' ? {} : { search }),
  },
})

export const permissionsRead = { query: {} }
