import { useEffect, useEffectEvent, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { RegistryAction, VaultRegistry } from './types/vault'

interface Props {
  busy: boolean
  run: (action: string) => void
  close?: () => void
  message: string
  select: (path: string, locate: boolean) => void
  rename?: (name: string) => void
}

export function VaultManager({ busy, select, rename, run, close, message }: Props) {
  const [registry, setRegistry] = useState<VaultRegistry>()
  const [editing, setEditing] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const [query, setQuery] = useState('')
  const [menu, setMenu] = useState('')
  const matches = registry?.recent.filter((v) =>
    [v.alias, v.name, v.path].some((value) => value?.toLowerCase().includes(query.trim().toLowerCase())),
  )

  async function update(request: RegistryAction) {
    setPending(true)
    setError('')
    try {
      const result = await invoke<VaultRegistry>('vault_registry', { request })
      setRegistry(result)
      setEditing('')
      setMenu('')
      if (request.action === 'rename' && request.path === result.last) {
        const entry = result.recent.find((v) => v.path === request.path)
        if (entry) rename?.(entry.alias ?? entry.name)
      }
    } catch (reason) {
      setError(String(reason))
    } finally {
      setPending(false)
    }
  }
  const load = useEffectEvent(() => update({ action: 'list' }))
  useEffect(() => {
    const reload = () => void load()
    reload()
    window.addEventListener('vault-startup-change', reload)
    return () => window.removeEventListener('vault-startup-change', reload)
  }, [])

  return (
    <fieldset
      className="recent-vaults"
      disabled={busy || pending}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && (editing || menu)) {
          event.preventDefault()
          setEditing('')
          setMenu('')
          return
        }
        if (editing || !['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return
        const rows = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>('.vault-name:enabled'),
        )
        const index = rows.indexOf(event.target as HTMLButtonElement)
        if (index < 0 && !(event.target instanceof HTMLInputElement && event.target.type === 'search')) return
        if (event.key === 'Enter') {
          if (index < 0) rows[0]?.click()
          return
        }
        event.preventDefault()
        rows[
          event.key === 'ArrowDown' ? Math.min(rows.length - 1, index + 1) : Math.max(0, index - 1)
        ]?.focus()
      }}
    >
      <div className="vault-actions">
        <strong>Threadmark</strong>
        <button onClick={() => run('create')}>Create vault</button>
        <button onClick={() => run('open')}>Open vault…</button>
        <button onClick={() => run('example')}>Start with an example</button>
        <button className="quick-start" onClick={() => run('quick-start')}>
          Quick Start
        </button>
        <button onClick={() => run('settings')}>Settings</button>
        {close && <button onClick={close}>Close</button>}
      </div>
      <div className="vault-list">
        <h2>Your vaults</h2>
        <input
          type="search"
          aria-label="Search vaults"
          placeholder="Search by name or folder"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setEditing('')
            setMenu('')
          }}
        />
        {(error || message) && <p role="alert">{error || message}</p>}
        {registry && (
          <>
            {!matches?.length && (
              <p>
                {registry.recent.length
                  ? 'No matching vaults.'
                  : 'Create a vault for your chapters and Story Bible, or open an existing project folder.'}
              </p>
            )}
            {[true, false].map((pinned) => {
              const entries = matches?.filter((v) => !!v.pinned === pinned)
              return (
                !!entries?.length && (
                  <section key={String(pinned)}>
                    <h3>{pinned ? 'Pinned' : 'Recent'}</h3>
                    {entries.map(({ path, alias, name, opened, unavailable }) => (
                      <article key={path}>
                        {editing === path ? (
                          <form
                            onSubmit={(event) => {
                              event.preventDefault()
                              void update({
                                action: 'rename',
                                path,
                                name: String(new FormData(event.currentTarget).get('alias')),
                              })
                            }}
                          >
                            <input
                              autoFocus
                              aria-label="Display name"
                              name="alias"
                              defaultValue={alias ?? name}
                              placeholder={name}
                            />
                            <button>Save</button>
                            <button type="button" onClick={() => setEditing('')}>
                              Cancel
                            </button>
                          </form>
                        ) : (
                          <>
                            <button
                              className="vault-name"
                              aria-label={alias ?? name}
                              disabled={unavailable}
                              onClick={() => select(path, false)}
                            >
                              {alias ?? name}
                              <small>{path}</small>
                              <small>
                                {unavailable
                                  ? 'Folder unavailable'
                                  : 'Last opened ' + new Date(opened * 1000).toLocaleDateString()}
                              </small>
                            </button>
                            {unavailable && <button onClick={() => select(path, true)}>Locate…</button>}
                            <button
                              aria-label={'Actions for ' + (alias ?? name)}
                              aria-expanded={menu === path}
                              onClick={() => setMenu(menu === path ? '' : path)}
                            >
                              •••
                            </button>
                            {menu === path && (
                              <div>
                                <button
                                  onClick={() => void update({ action: 'pin', path, enabled: !pinned })}
                                >
                                  {pinned ? 'Unpin' : 'Pin'}
                                </button>
                                {!unavailable && (
                                  <button onClick={() => void update({ action: 'reveal', path })}>
                                    Show in folder
                                  </button>
                                )}
                                <button
                                  onClick={() => {
                                    setMenu('')
                                    setEditing(path)
                                  }}
                                >
                                  Rename
                                </button>
                                <button onClick={() => void update({ action: 'remove', path })}>
                                  Remove from list
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </article>
                    ))}
                  </section>
                )
              )
            })}
            <label>
              <input
                type="checkbox"
                checked={registry.reopen}
                onChange={(event) => void update({ action: 'reopen', enabled: event.target.checked })}
              />{' '}
              Reopen last vault at startup
            </label>
          </>
        )}
      </div>
    </fieldset>
  )
}
