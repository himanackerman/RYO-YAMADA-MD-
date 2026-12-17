import { searchYoutube, downloadYoutube } from '../../lib/scrape/youtube.js'
import {
  sendMuseRichMessage,
  ensureMp3Buffer,
  ensureJpegBuffer,
  fetchBufferFromUrl,
  getDefaultCoverBuffer
} from '../../lib/core/museaudio.js?v=2'

const YT_URL_RE = /(?:youtu\.be\/|(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([a-zA-Z0-9_-]{11})/i

function formatNumber(num = 0) {
  if (num >= 1e9) return (num / 1e9).toFixed(1) + 'B'
  if (num >= 1e6) return (num / 1e6).toFixed(1) + 'M'
  if (num >= 1e3) return (num / 1e3).toFixed(1) + 'K'
  return String(num || 0)
}

async function resolveTrack(query) {
  const urlMatch = query.match(YT_URL_RE)
  let video = null

  if (urlMatch?.[1]) {
    const videoId = urlMatch[1]
    const results = await searchYoutube(videoId).catch(() => [])
    video = results.find(v => v.videoId === videoId) || results[0] || {
      videoId,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      title: 'YouTube Audio',
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      timestamp: '-',
      views: 0,
      author: { name: 'YouTube' }
    }
  } else {
    const results = await searchYoutube(query).catch(() => [])
    video = results[0] || null
  }

  let dl = null
  if (video?.url) {
    dl = await downloadYoutube(video.url, 'audio', '128').catch(() => null)
  }

  if (!dl?.downloadUrl && global.APIs?.faa) {
    const endpoint = video?.url
      ? `${global.APIs.faa}/faa/ytmp3?url=${encodeURIComponent(video.url)}`
      : `${global.APIs.faa}/faa/ytplay?query=${encodeURIComponent(query)}`

    const res = await fetch(endpoint, { signal: AbortSignal.timeout(25000) }).catch(() => null)
    const json = res?.ok ? await res.json().catch(() => null) : null
    if (json?.status && json?.result?.mp3) {
      const r = json.result
      const extractedId = (r.url || '').match(YT_URL_RE)?.[1] || ''
      video = video || {
        videoId: extractedId,
        url: r.url || '',
        title: r.title || query,
        thumbnail: r.thumbnail || '',
        timestamp: r.duration || '-',
        views: r.views || 0,
        author: { name: r.author || 'YouTube' }
      }
      dl = {
        status: true,
        title: r.title || video.title,
        thumbnail: r.thumbnail || video.thumbnail,
        duration: r.duration || video.timestamp || '-',
        downloadUrl: r.mp3
      }
    }
  }

  if (!video || !dl?.downloadUrl) {
    throw new Error('Lagu tidak ditemukan atau gagal mengambil link audio.')
  }

  const videoId = video.videoId || (video.url || '').match(YT_URL_RE)?.[1] || ''
  const thumbCandidates = [
    video.thumbnail,
    dl.thumbnail,
    videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '',
    videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : ''
  ].filter(Boolean)

  return {
    title: dl.title || video.title || 'YouTube Audio',
    author: video.author?.name || 'YouTube',
    duration: video.timestamp || dl.duration || '-',
    views: video.views || 0,
    url: video.url || '',
    thumbCandidates: [...new Set(thumbCandidates)],
    downloadUrl: dl.downloadUrl,
    headers: dl.headers || {}
  }
}

async function resolveCoverBuffer(conn, sender, thumbCandidates) {
  for (const url of thumbCandidates) {
    try {
      const fetched = await fetchBufferFromUrl(url)
      if (fetched?.buffer?.length) {
        return await ensureJpegBuffer(fetched.buffer)
      }
    } catch {}
  }
  return await getDefaultCoverBuffer(conn, sender)
}

const handler = async (m, { conn, text, usedPrefix, command }) => {
  if (!text?.trim()) {
    return m.reply(
      `Contoh penggunaan:\n` +
      `• *${usedPrefix + command} swim chase atlantic*\n` +
      `• *${usedPrefix + command} https://youtu.be/dQw4w9WgXcQ*\n\n` +
      `_(Tampilan Muse/Podcast hanya terlihat di WhatsApp Reguler)_`
    )
  }

  await m.react('🎧')

  try {
    const track = await resolveTrack(text.trim())

    const [audioFetched, coverBuffer] = await Promise.all([
      fetchBufferFromUrl(track.downloadUrl, track.headers),
      resolveCoverBuffer(conn, m.sender, track.thumbCandidates)
    ])

    if (!audioFetched?.buffer?.length) {
      throw new Error('Gagal mengunduh file audio YouTube.')
    }

    const mp3Buffer = await ensureMp3Buffer(audioFetched.buffer, audioFetched.mime)

    const ts = Date.now()
    const trackDir = `sandbox://workspace/podcasts/podcast-track-${ts}`
    const items = [
      {
        buffer: mp3Buffer,
        mediaType: 'audio',
        mimetype: 'audio/mpeg',
        filename: 'podcast-track.mp3',
        sandboxPath: `${trackDir}/podcast-track.mp3`,
        label: track.title
      }
    ]

    if (coverBuffer?.length) {
      items.push(
        {
          buffer: coverBuffer,
          mediaType: 'image',
          mimetype: 'image/jpeg',
          filename: 'menu.jpg',
          sandboxPath: `${trackDir}/cover/menu.jpg`,
          label: 'Custom Cover'
        },
        {
          buffer: coverBuffer,
          mediaType: 'image',
          mimetype: 'image/jpeg',
          filename: `image-${ts}.jpg`,
          sandboxPath: `sandbox://workspace/imagine_media/${ts}/image-${ts}.jpg`,
          label: 'Custom Image'
        }
      )
    }

    const captionLines = [
      `🎵 *${track.title}*`,
      `👤 ${track.author} • ⏱️ ${track.duration}${track.views ? ` • 👁️ ${formatNumber(track.views)}` : ''}`
    ]
    if (track.url) captionLines.push(`🔗 ${track.url}`)

    await sendMuseRichMessage(conn, m.chat, {
      introText: captionLines.join('\n'),
      thumbnailUrl: track.thumbCandidates[0] || '',
      items
    })

    await m.react('✅')
  } catch (e) {
    console.error('[play3] error:', e)
    await m.react('❌')
    return m.reply(`⚠️ Gagal memutar lagu.\nReason: ${e?.message || e}`)
  }
}

handler.help = ['play3 <judul/link youtube>']
handler.tags = ['downloader']
handler.command = /^play3$/i
handler.limit = true

export default handler
