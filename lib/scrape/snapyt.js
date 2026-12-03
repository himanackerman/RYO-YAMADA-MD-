/**
 * Scraper : YouTube Video & Audio Downloader
 * base : https://www.snapyt.app
 * creator : hilman
 * channel : https://whatsapp.com/channel/0029VbAYjQgKrWQulDTYcg2K
 */

import * as cheerio from 'cheerio'

const SNAPYT_AJAX = 'https://www.snapyt.app/wp-admin/admin-ajax.php'

const HEADERS = {
  'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
  origin: 'https://www.snapyt.app',
  referer: 'https://www.snapyt.app/',
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36'
}

async function getNonce() {
  const res = await fetch(SNAPYT_AJAX, {
    method: 'POST',
    headers: HEADERS,
    body: 'action=vd_fresh_nonce'
  })
  if (!res.ok) throw new Error(`SnapYT Nonce Error: ${res.status}`)
  const json = await res.json()
  if (!json?.success || !json?.data?.nonce) {
    throw new Error('Gagal mengambil nonce SnapYT')
  }
  return json.data.nonce
}

/**
 * Scrape daftar format video/audio YouTube melalui snapyt.app
 * @param {string} url URL video YouTube
 * @returns {Promise<object>}
 */
async function snapyt(url) {
  const cleanUrl = String(url || '').trim()
  if (!cleanUrl || !/^https?:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be)\//i.test(cleanUrl)) {
    throw new Error('URL YouTube tidak valid')
  }

  const nonce = await getNonce()

  const procRes = await fetch(SNAPYT_AJAX, {
    method: 'POST',
    headers: HEADERS,
    body: new URLSearchParams({
      action: 'process_video_url',
      video_url: cleanUrl,
      security: nonce
    }).toString()
  })

  if (!procRes.ok) throw new Error(`SnapYT Process Error: ${procRes.status}`)
  const procJson = await procRes.json()

  if (!procJson?.success || !procJson?.data?.redirect) {
    throw new Error(
      typeof procJson?.data === 'string'
        ? procJson.data
        : 'Gagal memproses URL YouTube di SnapYT'
    )
  }

  const previewRes = await fetch(procJson.data.redirect, {
    headers: {
      referer: 'https://www.snapyt.app/',
      'user-agent': HEADERS['user-agent']
    }
  })

  if (!previewRes.ok) throw new Error(`SnapYT Preview Error: ${previewRes.status}`)
  const html = await previewRes.text()
  const $ = cheerio.load(html)

  const title =
    $('.video-title, .op-title, h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    ''

  const thumbnail =
    $('img[src*="ytimg.com"]').first().attr('src') ||
    $('meta[property="og:image"]').attr('content') ||
    ''

  const formats = []
  $('#fmt-select option').each((_, el) => {
    const $el = $(el)
    const directUrl = $el.attr('data-url') || ''
    const forceUrl = $el.attr('data-force') || ''
    if (!directUrl && !forceUrl) return

    formats.push({
      label: $el.text().replace(/\s+/g, ' ').trim(),
      kind: $el.attr('data-kind') || '',
      size: $el.attr('data-size') || '',
      url: directUrl,
      forceUrl
    })
  })

  if (!formats.length) {
    throw new Error('Format unduhan tidak ditemukan di SnapYT')
  }

  const videoReady = formats.find(f => f.kind === 'video+audio') || formats[0]
  const audioOnly = formats.find(f => /audio/i.test(f.kind) && f.kind !== 'video+audio') || null

  return {
    status: true,
    title,
    thumbnail,
    previewUrl: procJson.data.redirect,
    video: videoReady,
    audio: audioOnly,
    formats
  }
}

export { snapyt, getNonce }
export default snapyt
