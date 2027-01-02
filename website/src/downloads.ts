type Hints = { architecture?: string; bitness?: string }
type Browser = Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & {
  userAgentData?: { getHighEntropyValues(keys: string[]): Promise<Hints> }
}

const silicon = { label: 'Mac (Apple silicon)', target: 'aarch64-apple-darwin', installer: '.dmg' }
const intel = { label: 'Mac (Intel)', target: 'x86_64-apple-darwin', installer: '.dmg' }
const windows = { label: 'Windows (x64)', target: 'x86_64-pc-windows-msvc', installer: '-setup.exe' }
const linux = { label: 'Linux (x64)', target: 'x86_64-unknown-linux-gnu', installer: '.AppImage' }

export async function platforms(browser: Browser) {
  const ua = browser.userAgent
  if (/Android|Mobile|iPhone|iPad|CrOS/i.test(ua)) return []
  const mac = /Macintosh/.test(ua)
  if (mac && browser.maxTouchPoints > 1) return []

  const hints = await browser.userAgentData
    ?.getHighEntropyValues(['architecture', 'bitness'])
    .catch(() => undefined)
  const arch = hints?.architecture
  if (hints?.bitness === '32') return []
  if (mac) {
    // Apple silicon browsers also report "Intel Mac OS X".
    if (arch === 'arm') return [silicon]
    if (arch === 'x86') return [intel]
    return [silicon, intel]
  }
  if (arch && arch !== 'x86') return []
  if (/arm|aarch64/i.test(ua)) return []
  if (hints?.bitness !== '64' && !/Win64|WOW64|x86_64|x64|amd64/i.test(ua)) return []
  if (/Windows NT/.test(ua)) return [windows]
  if (/Linux/.test(ua)) return [linux]
  return []
}

type Release = { tag_name: string; assets: { name: string }[] }

export async function enhanceDownload(button: HTMLAnchorElement, cli: boolean) {
  const targets = await platforms(navigator)
  if (!targets.length) return
  const response = await fetch(
    'https://api.github.com/repos/ChristopherScottDenny/threadmark/releases/latest',
  )
  if (!response.ok) return
  const release = (await response.json()) as Partial<Release> | null
  if (typeof release?.tag_name !== 'string' || !Array.isArray(release.assets)) return
  const tag = release.tag_name
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) return

  const links = document.createElement('span')
  links.className = 'download-options'
  for (const { label, target, installer } of targets) {
    const archive = target.includes('windows') ? '.zip' : '.tar.gz'
    const name = cli ? `threadmark-${tag}-${target}${archive}` : `Threadmark-${tag}-${target}${installer}`
    if (!release.assets.some((asset) => asset?.name === name)) return
    const link = document.createElement('a')
    link.className = 'download-button'
    link.href = `${button.href}/download/${tag}/${name}`
    link.textContent = `Download ${cli ? 'CLI' : 'Threadmark'} ${tag} for ${label}`
    links.append(link)
  }
  button.classList.remove('download-button')
  button.textContent = 'All downloads on GitHub'
  button.replaceWith(links)
  links.append(button)
}
