const pattern = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-rc\.([1-9]\d*))?$/

export function parseTag(tag) {
  const match = pattern.exec(tag)
  if (!match || match[0] !== tag) throw Error('Expected vX.Y.Z or vX.Y.Z-rc.N')
  const [, major, minor, patch, rc] = match
  return { base: 'v' + [major, minor, patch].join('.'), rc: rc ? BigInt(rc) : null }
}

export function newer(left, right) {
  const a = parseTag(left)
  const b = parseTag(right)
  if (a.base !== b.base) return a.base.localeCompare(b.base, 'en', { numeric: true }) > 0
  return b.rc !== null && (a.rc === null || a.rc > b.rc)
}

export function nextCandidate(version, tags) {
  const target = 'v' + version
  const { rc } = parseTag(target)
  if (rc !== null) throw Error('Enter the target version without an RC suffix')
  let highest = 0n
  for (const tag of tags) {
    if (!pattern.test(tag)) continue
    const current = parseTag(tag)
    if (current.rc === null && !newer(target, tag)) throw Error('Already released at ' + tag)
    if (current.base === target && current.rc > highest) highest = current.rc
  }
  return target + '-rc.' + (highest + 1n)
}
