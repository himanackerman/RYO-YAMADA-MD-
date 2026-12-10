import { fileTypeFromBuffer } from 'file-type'

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const DEFAULT_EXPIRE_SECONDS = 3600
const MIN_EXPIRE_SECONDS = 60
const MAX_EXPIRE_SECONDS = 172800

function clampExpire(seconds) {
  const num = Number(seconds)
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_EXPIRE_SECONDS
  return Math.max(MIN_EXPIRE_SECONDS, Math.min(MAX_EXPIRE_SECONDS, Math.round(num)))
}

async function resolveFileMeta(buffer, filename, mime) {
  const detected = await fileTypeFromBuffer(buffer).catch(() => null)
  const resolvedMime = mime && mime !== 'application/octet-stream'
    ? mime
    : (detected?.mime || 'application/octet-stream')
  const ext = detected?.ext || (resolvedMime.includes('/') ? resolvedMime.split('/')[1].split(';')[0] : 'bin')
  const resolvedName = filename && filename !== 'file.bin' ? filename : `file.${ext}`
  return { filename: resolvedName, mime: resolvedMime }
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Upload temporary file to tmpfiles.org (expires in 60s - 48h, default 1h)
 * and resolve the signed direct-download URL from its /dl/ page.
 */
export async function uploadTmpfiles(buffer, filename = 'file.bin', mime = 'application/octet-stream', expireSeconds = DEFAULT_EXPIRE_SECONDS) {
  const meta = await resolveFileMeta(buffer, filename, mime)
  const expire = clampExpire(expireSeconds)

  const form = new FormData()
  form.append('file', new Blob([buffer], { type: meta.mime }), meta.filename)
  form.append('expire', String(expire))

  const uploadRes = await fetch('https://tmpfiles.org/api/v1/upload', {
    method: 'POST',
    headers: { 'User-Agent': BROWSER_UA },
    body: form,
    signal: AbortSignal.timeout(20000)
  })

  if (!uploadRes.ok) {
    throw new Error(`tmpfiles upload HTTP ${uploadRes.status}`)
  }

  const json = await uploadRes.json()
  const pageUrl = json?.data?.url
  const pathMatch = /^https?:\/\/tmpfiles\.org\/(.+)$/i.exec(pageUrl || '')
  if (!pathMatch?.[1]) {
    throw new Error('tmpfiles response invalid')
  }

  const dlPageUrl = `https://tmpfiles.org/dl/${pathMatch[1]}`
  const dlPageRes = await fetch(dlPageUrl, {
    headers: { 'User-Agent': BROWSER_UA },
    signal: AbortSignal.timeout(15000)
  })

  if (!dlPageRes.ok) {
    throw new Error(`tmpfiles dl page HTTP ${dlPageRes.status}`)
  }

  const html = await dlPageRes.text()
  const signedRe = new RegExp(`https?:\\/\\/tmpfiles\\.org\\/dl\\/[^"'\\s<>]+\\/${escapeRegex(pathMatch[1])}`, 'i')
  const directMatch = html.match(signedRe) || html.match(/https?:\/\/tmpfiles\.org\/dl\/[0-9]+\.[a-f0-9]+\/[^"'\s<>]+/i)

  if (!directMatch?.[0]) {
    throw new Error('tmpfiles direct URL not found')
  }

  return {
    url: directMatch[0],
    pageUrl,
    provider: 'tmpfiles',
    expiresIn: expire
  }
}

/**
 * Fallback uploader for images via pic.surf (direct image/* URL).
 */
export async function uploadPicSurf(buffer, filename = 'image.jpg', mime = 'image/jpeg') {
  const meta = await resolveFileMeta(buffer, filename, mime)
  if (!meta.mime.startsWith('image/')) {
    throw new Error('pic.surf only supports images')
  }

  const form = new FormData()
  form.append('file', new Blob([buffer], { type: meta.mime }), meta.filename)
  form.append('expiration', '1d')

  const res = await fetch('https://www.pic.surf/upload.php', {
    method: 'POST',
    headers: { 'User-Agent': BROWSER_UA },
    body: form,
    signal: AbortSignal.timeout(20000)
  })

  if (!res.ok) {
    throw new Error(`pic.surf HTTP ${res.status}`)
  }

  const data = await res.json()
  if (!data?.identifier) {
    throw new Error('pic.surf identifier missing')
  }

  return {
    url: `https://www.pic.surf/${data.identifier}`,
    provider: 'pic.surf',
    expiresIn: 86400
  }
}

/**
 * Fallback uploader via cdn.nekohime.site (direct media URL).
 */
export async function uploadNekohime(buffer, filename = 'file.bin', mime = 'application/octet-stream') {
  const meta = await resolveFileMeta(buffer, filename, mime)
  const form = new FormData()
  form.append('file', new Blob([buffer], { type: meta.mime }), meta.filename)

  const res = await fetch('https://cdn.nekohime.site/upload', {
    method: 'POST',
    headers: { 'User-Agent': BROWSER_UA },
    body: form,
    signal: AbortSignal.timeout(20000)
  })

  if (!res.ok) {
    throw new Error(`nekohime HTTP ${res.status}`)
  }

  const data = await res.json()
  const first = data?.files?.[0]
  const url = typeof first === 'string' ? first : first?.url
  if (!url) {
    throw new Error('nekohime URL missing')
  }

  return {
    url,
    provider: 'nekohime',
    expiresIn: null
  }
}

/**
 * Upload temporary expiring file with automatic fallback.
 * Primary: tmpfiles.org (expiring 60s-48h, default 1h)
 * Fallbacks: pic.surf (images), cdn.nekohime.site
 */
export async function tempUpload(buffer, filename = 'file.bin', mime = 'application/octet-stream', options = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Buffer file kosong')
  }

  const meta = await resolveFileMeta(buffer, filename, mime)
  const expire = clampExpire(options.expire ?? DEFAULT_EXPIRE_SECONDS)

  const providers = [
    () => uploadTmpfiles(buffer, meta.filename, meta.mime, expire)
  ]
  if (meta.mime.startsWith('image/')) {
    providers.push(() => uploadPicSurf(buffer, meta.filename, meta.mime))
  }
  providers.push(() => uploadNekohime(buffer, meta.filename, meta.mime))

  let lastError = null
  for (const run of providers) {
    try {
      return await run()
    } catch (err) {
      lastError = err
    }
  }

  throw lastError || new Error('Semua uploader gagal')
}

export default tempUpload
