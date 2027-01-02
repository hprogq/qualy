'use client'

import * as stylex from '@stylexjs/stylex'
import { Building2Icon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { RECENT_TENANT_COOKIE, RECENT_TENANT_MAX_AGE } from '@qualy/auth-contract/recent-tenant'
import { SearchSelect } from '@qualy/ui/search-select'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { authApi } from './api.ts'
import { doorstep } from './password/form-styles.ts'
import { AuthShell } from './sign-in/AuthShell.tsx'
import { Block, SignInHeader } from './sign-in/parts.tsx'
import { pageStyles } from './sign-in/page-styles.ts'

// Which tenant is theirs, asked of whoever comes to the deployment's own
// address, in the frame the sign-in page stands in. Each tenant has an
// address of its own, and choosing one is going there: this page signs nobody
// in and keeps nothing but the last choice, in this browser.

const styles = stylex.create({
  // the widget's own line gives way to the one the fields of these pages have
  field: { paddingInlineEnd: 40, textOverflow: 'ellipsis' },
})

export interface RenderedTenants {
  /** nothing where the server could not read them, and the page asks for itself */
  readonly tenants: readonly { readonly name: string; readonly address: string }[] | undefined
  /** the address chosen here before */
  readonly recent: string | null
}

/** without its scheme, as somebody would read it out */
const spoken = (address: string) => new URL(address).host

export default function TenantsPage({ rendered }: { rendered?: RenderedTenants } = {}) {
  const query = useApiQuery(authApi)
  const listed = useQuery({
    ...query.auth.listTenants.queryOptions(),
    ...(rendered?.tenants === undefined ? {} : { initialData: { tenants: rendered.tenants } }),
  })
  const tenants = listed.data?.tenants ?? []
  const [chosen, choose] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)
  // the one chosen before, or the only one there is
  const offered =
    tenants.find(({ address }) => address === rendered?.recent) ??
    (tenants.length === 1 ? tenants[0] : undefined)
  const address = chosen ?? offered?.address ?? ''

  const go = (event: FormEvent) => {
    event.preventDefault()
    if (address === '' || leaving) return
    setLeaving(true)
    document.cookie = `${RECENT_TENANT_COOKIE}=${encodeURIComponent(address)}; path=/; max-age=${RECENT_TENANT_MAX_AGE}; samesite=lax${window.location.protocol === 'https:' ? '; secure' : ''}`
    window.location.assign(address)
  }

  return (
    <AuthShell waiting={leaving}>
      <div {...stylex.props(pageStyles.panel)}>
        <SignInHeader tenant={null} />
        {listed.isSuccess && tenants.length === 0 ? (
          <Block
            testId="tenants-none"
            icon={<Building2Icon size={18} />}
            title={m.tenants_noneTitle()}
            body={m.tenants_noneBody()}
          />
        ) : (
          <form onSubmit={go} {...stylex.props(doorstep.form)}>
            <div {...stylex.props(doorstep.field)}>
              <label htmlFor="tenant" {...stylex.props(doorstep.label)}>
                {m.tenants_field()}
              </label>
              <SearchSelect
                id="tenant"
                value={address}
                options={tenants.map(({ name, address }) => ({
                  value: address,
                  label: name,
                  details: { title: name, description: spoken(address) },
                }))}
                placeholder={m.tenants_placeholder()}
                noMatches={m.tenants_noMatches()}
                disabled={leaving}
                onValueChange={choose}
                xstyle={[doorstep.input, styles.field]}
              />
            </div>
            <button
              type="submit"
              disabled={address === '' || leaving}
              {...stylex.props(doorstep.primary)}
            >
              {m.tenants_continue()}
            </button>
          </form>
        )}
      </div>
    </AuthShell>
  )
}
