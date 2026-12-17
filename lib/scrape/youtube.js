import { snapyt } from './snapyt.js'
import { yttowav } from './yttowav.js'

const extractVideoId = url => {
  const match = String(url || '').match(
    /(?:youtu\.be\/|(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([a-zA-Z0-9_-]{11})/i
  )
  return match ? match[1] : null
}

export async function searchYoutube(query) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=id&gl=ID`
  const res = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7'
    }
  })

  if (!res.ok) throw new Error(`HTTP ${res.status}`)

  const html = await res.text()
  const match = html.match(/var ytInitialData = ({.*?});<\/script>/)
  if (!match) throw new Error('Gagal memparsing data pencarian YouTube.')

  const data = JSON.parse(match[1])
  const contents = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || []
  const videos = []

  for (const section of contents) {
    const items = section?.itemSectionRenderer?.contents || []
    for (const item of items) {
      const video = item.videoRenderer
      if (!video || !video.videoId) continue

      const title = video.title?.runs?.map(r => r.text).join('') || 'Tanpa Judul'
      const timestamp = video.lengthText?.simpleText || 'LIVE'
      const viewText = video.viewCountText?.simpleText || video.shortViewCountText?.simpleText || '0'
      const views = parseInt(viewText.replace(/\D/g, ''), 10) || 0
      const thumbnails = video.thumbnail?.thumbnails || []
      const thumbnail = thumbnails[thumbnails.length - 1]?.url || `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`
      const author = video.ownerText?.runs?.[0]?.text || 'Unknown'
      const ago = video.publishedTimeText?.simpleText || ''

      videos.push({
        videoId: video.videoId,
        url: `https://www.youtube.com/watch?v=${video.videoId}`,
        title,
        timestamp,
        views,
        thumbnail,
        author: {
          name: author
        },
        ago
      })
    }
  }

  return videos
}

const downloadYoutube = async (
  url,
  type = 'audio',
  quality = '128'
) => {
  const cleanUrl = String(url || '').trim()

  if (!cleanUrl || !/^https?:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be)\//i.test(cleanUrl)) {
    throw new Error('URL YouTube tidak valid')
  }

  if (!['audio', 'video'].includes(type)) {
    throw new Error('Type harus audio atau video')
  }

  const videoId = extractVideoId(cleanUrl)
  const targetUrl = videoId
    ? `https://www.youtube.com/watch?v=${videoId}`
    : cleanUrl

  let lastErr = null

  if (type === 'audio') {
    try {
      const ytw = await yttowav(targetUrl, 'mp3')
      if (ytw?.status && ytw?.downloadUrl) {
        return {
          status: true,
          title: ytw.title,
          thumbnail: ytw.thumbnail || '',
          duration: ytw.duration || '-',
          type,
          quality: String(quality),
          key: ytw.jobId || '',
          downloadUrl: ytw.downloadUrl,
          headers: ytw.headers || {}
        }
      }
    } catch (e) { lastErr = e }
  }

  try {
    const sy = await snapyt(targetUrl)
    if (sy?.status) {
      if (type === 'audio') {
        const chosen =
          sy.formats.find(f => /audio/i.test(f.kind) && /m4a|mp3/i.test(f.label)) ||
          sy.audio ||
          sy.video
        const downloadUrl = chosen?.url || chosen?.forceUrl
        if (downloadUrl) {
          return {
            status: true,
            title: sy.title,
            thumbnail: sy.thumbnail,
            duration: '-',
            type,
            quality: String(quality),
            key: '',
            downloadUrl
          }
        }
      } else {
        const chosen =
          sy.formats.find(f => f.kind === 'video+audio' && f.label.includes(`${quality}p`)) ||
          sy.video ||
          sy.formats[0]
        const downloadUrl = chosen?.url || chosen?.forceUrl
        if (downloadUrl) {
          const qMatch = chosen?.label?.match(/(\d{3,4})p/)
          return {
            status: true,
            title: sy.title,
            thumbnail: sy.thumbnail,
            duration: '-',
            type,
            quality: qMatch ? qMatch[1] : String(quality),
            key: '',
            downloadUrl
          }
        }
      }
    }
  } catch (e) { lastErr = e }

  throw lastErr || new Error('Gagal mengunduh media YouTube')
}

export async function fetchYoutubeMediaBuffer(downloadUrl, headers = {}) {
  const res = await fetch(downloadUrl, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36',
      ...headers
    },
    signal: AbortSignal.timeout(60000)
  })
  if (!res.ok) {
    throw new Error(`Gagal mengambil stream (${res.status})`)
  }
  const mime = res.headers.get('content-type') || ''
  if (/text\/html/i.test(mime)) {
    throw new Error('Link download mengembalikan halaman HTML, bukan media.')
  }
  const buffer = Buffer.from(await res.arrayBuffer())
  if (!buffer.length) {
    throw new Error('File media kosong.')
  }
  return { buffer, mime }
}

export { downloadYoutube }
export default searchYoutube
