/**
 * Scraper : YouTube Audio Converter (MP3, WAV, FLAC, M4A, OGG)
 * base : https://yttowav.net
 * creator : hilman
 * channel : https://whatsapp.com/channel/0029VbAYjQgKrWQulDTYcg2K
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36'

export const YTTOWAV_HEADERS = {
  origin: 'https://yttowav.net',
  referer: 'https://yttowav.net/',
  'user-agent': UA
}

const VALID_FORMATS = new Set(['wav', 'mp3', 'flac', 'm4a', 'ogg'])

function normalizeUrl(url) {
  const clean = String(url || '').trim()
  const ytMatch = clean.match(
    /(?:youtu\.be\/|(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([a-zA-Z0-9_-]{11})/i
  )
  return ytMatch ? `https://www.youtube.com/watch?v=${ytMatch[1]}` : clean
}

async function yttowav(url, format = 'mp3') {
  const targetUrl = normalizeUrl(url)
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    throw new Error('URL YouTube tidak valid')
  }

  const fmt = VALID_FORMATS.has(String(format).toLowerCase())
    ? String(format).toLowerCase()
    : 'mp3'

  const convertUrl = `https://yttowav.net/convert.php?url=${encodeURIComponent(targetUrl)}&format=${encodeURIComponent(fmt)}`

  let data = null
  let lastErr = null
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(convertUrl, {
        headers: {
          referer: 'https://yttowav.net/id/',
          'user-agent': UA
        },
        signal: AbortSignal.timeout(attempt === 0 ? 8000 : 25000)
      })
      if (!res.ok) throw new Error(`YTtoWAV Convert Error: ${res.status}`)
      data = await res.json()
      lastErr = null
      break
    } catch (err) {
      lastErr = err
    }
  }

  if (lastErr) throw lastErr
  if (!data?.success || !data?.job_id) {
    throw new Error(data?.message || data?.error || 'YTtoWAV gagal memulai konversi')
  }

  const title = data.video_info?.title || 'YouTube Audio'
  const thumbnail = data.video_info?.thumbnail || ''
  const duration = data.video_info?.duration && data.video_info.duration !== 'Unknown'
    ? data.video_info.duration
    : '-'

  let statusUrl = `https://api.yttowav.net/api/wait/${encodeURIComponent(data.job_id)}`

  for (let i = 0; i < 20; i++) {
    const progRes = await fetch(statusUrl, {
      headers: YTTOWAV_HEADERS,
      signal: AbortSignal.timeout(20000)
    })

    if (progRes.status === 404 && statusUrl.includes('/api/wait/')) {
      statusUrl = statusUrl.replace('/api/wait/', '/api/status/')
      continue
    }

    if (!progRes.ok) {
      throw new Error(`YTtoWAV Status Error: ${progRes.status}`)
    }

    const progData = await progRes.json()
    if (progData?.error || progData?.status === 'error' || progData?.status === 'failed') {
      throw new Error(progData.message || progData.error || 'YTtoWAV gagal memproses audio')
    }

    const dl = progData?.download_url || progData?.url
    const done = dl && (progData.status === 'done' || progData.status === 'completed' || progData.success === true)

    if (done) {
      let downloadUrl = dl.startsWith('http') ? dl : `https://api.yttowav.net${dl}`
      if (title && !downloadUrl.includes('title=')) {
        downloadUrl += `${downloadUrl.includes('?') ? '&' : '?'}title=${encodeURIComponent(title)}`
      }
      return {
        status: true,
        title,
        thumbnail,
        duration,
        format: fmt,
        jobId: data.job_id,
        downloadUrl,
        headers: YTTOWAV_HEADERS
      }
    }

    await new Promise(resolve => setTimeout(resolve, 1500))
  }

  throw new Error('YTtoWAV timeout menunggu hasil konversi')
}

export { yttowav }
export default yttowav
