'use client'

import * as stylex from '@stylexjs/stylex'
import { Building2Icon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import {
  RECENT_INSTITUTION_COOKIE,
  RECENT_INSTITUTION_MAX_AGE,
} from '@qualy/auth-contract/recent-institution'
import { SearchSelect } from '@qualy/ui/search-select'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { authApi } from './api.ts'
import { doorstep } from './password/form-styles.ts'
import { AuthShell } from './sign-in/AuthShell.tsx'
import { Block, SignInHeader } from './sign-in/parts.tsx'
import { pageStyles } from './sign-in/page-styles.ts'

// Which institution is theirs, asked of whoever comes to the deployment's own
// address, in the frame the sign-in page stands in. Each institution has an
// address of its own, and choosing one is going there: this page signs nobody
// in and keeps nothing but the last choice, in this browser.

const styles = stylex.create({
  // the widget's own line gives way to the one the fields of these pages have
  field: { paddingInlineEnd: 40, textOverflow: 'ellipsis' },
})

export interface RenderedInstitutions {
  /** nothing where the server could not read them, and the page asks for itself */
  readonly institutions: readonly { readonly name: string; readonly address: string }[] | undefined
  /** the address chosen here before */
  readonly recent: string | null
}

/** without its scheme, as somebody would read it out */
const spoken = (address: string) => new URL(address).host

export default function InstitutionsPage({ rendered }: { rendered?: RenderedInstitutions } = {}) {
  const query = useApiQuery(authApi)
  const listed = useQuery({
    ...query.auth.listInstitutions.queryOptions(),
    ...(rendered?.institutions === undefined
      ? {}
      : { initialData: { institutions: rendered.institutions } }),
  })
  const institutions = listed.data?.institutions ?? []
  const [chosen, choose] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)
  // the one chosen before, or the only one there is
  const offered =
    institutions.find(({ address }) => address === rendered?.recent) ??
    (institutions.length === 1 ? institutions[0] : undefined)
  const address = chosen ?? offered?.address ?? ''

  const go = (event: FormEvent) => {
    event.preventDefault()
    if (address === '' || leaving) return
    setLeaving(true)
    document.cookie = `${RECENT_INSTITUTION_COOKIE}=${encodeURIComponent(address)}; path=/; max-age=${RECENT_INSTITUTION_MAX_AGE}; samesite=lax${window.location.protocol === 'https:' ? '; secure' : ''}`
    window.location.assign(address)
  }

  return (
    <AuthShell waiting={leaving}>
      <div {...stylex.props(pageStyles.panel)}>
        <SignInHeader tenant={null} />
        {listed.isSuccess && institutions.length === 0 ? (
          <Block
            testId="institutions-none"
            icon={<Building2Icon size={18} />}
            title={m.institutions_noneTitle()}
            body={m.institutions_noneBody()}
          />
        ) : (
          <form onSubmit={go} {...stylex.props(doorstep.form)}>
            <div {...stylex.props(doorstep.field)}>
              <label htmlFor="institution" {...stylex.props(doorstep.label)}>
                {m.institutions_field()}
              </label>
              <SearchSelect
                id="institution"
                value={address}
                options={institutions.map(({ name, address }) => ({
                  value: address,
                  label: name,
                  details: { title: name, description: spoken(address) },
                }))}
                placeholder={m.institutions_placeholder()}
                noMatches={m.institutions_noMatches()}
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
              {m.institutions_continue()}
            </button>
          </form>
        )}
      </div>
    </AuthShell>
  )
}
