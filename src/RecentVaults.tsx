import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { RegistryAction, VaultRegistry } from './types/vault'

interface Props {
  busy: boolean
  select: (path: string, locate: boolean) => void
  rename?: (name: string) => void
}

export function RecentVaults({ busy, select, rename }: Props) {
  const [registry, setRegistry] = useState<VaultRegistry>()
  const [editing, setEditing] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function update(request: RegistryAction) {
    setPending(true)
    setError('')
    try {
      const result = await invoke<VaultRegistry>('vault_registry', { request })
      setRegistry(result)
      setEditing('')
      if (request.action === 'rename' && request.path === result.last) {
        const entry = result.recent.find(v => v.path === request.path)
        if (entry) rename?.(entry.alias ?? entry.name)
      }
    } catch (reason) {
      setError(String(reason))
    } finally {
      setPending(false)
    }
  }
  useEffect(() => { void update({ action: 'list' }) }, [])

  return <fieldset className="recent-vaults" disabled={busy || pending}>
    <legend>Recent vaults</legend>
    {error && <p role="alert">{error}</p>}
    {registry && <>
      {!registry.recent.length && <p>Vaults you open will appear here.</p>}
      {registry.recent.map(({ path, alias, name, opened, unavailable }) =>
        <article key={path}>
          {editing === path ? <form onSubmit={event => {
            event.preventDefault()
            void update({ action: 'rename', path, name: String(new FormData(event.currentTarget).get('alias')) })
          }}>
            <input autoFocus aria-label="Display name" name="alias" defaultValue={alias ?? name} placeholder={name} />
            <button>Save</button>
            <button type="button" onClick={() => setEditing('')}>Cancel</button>
          </form> : <button className="vault-name" disabled={unavailable} onClick={() => select(path, false)}>{alias ?? name}</button>}
          <small>{path}</small>
          <small>{unavailable ? 'Folder unavailable' : 'Last opened ' + new Date(opened * 1000).toLocaleDateString()}</small>
          {!editing && <div>
            {unavailable ? <button onClick={() => select(path, true)}>Locate…</button> :
              <button onClick={() => void update({ action: 'reveal', path })}>Show in folder</button>}
            <button onClick={() => setEditing(path)}>Rename</button>
            <button onClick={() => void update({ action: 'remove', path })}>Remove from list</button>
          </div>}
        </article>)}
      <label><input type="checkbox" checked={registry.reopen}
        onChange={event => void update({ action: 'reopen', enabled: event.target.checked })} /> Reopen last vault at startup</label>
    </>}
  </fieldset>
}
