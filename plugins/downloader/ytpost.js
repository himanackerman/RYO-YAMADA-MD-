/*
* Fitur   : YouTube Thumbnail & Community Post Image Downloader
* Type   : Plugin ESM
* Base   : https://tubepilot.ai
* Author : Hilman
*/

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

const THUMB_QUALITIES = [
  { key: 'maxres', label: '1280x720', file: 'maxresdefault.jpg' },
  { key: 'sd', label: '640x480', file: 'sddefault.jpg' },
  { key: 'hq', label: '480x360', file: 'hqdefault.jpg' },
  { key: 'mq', label: '320x180', file: 'mqdefault.jpg' },
  { key: 'default', label: '120x90', file: 'default.jpg' }
]

function extractVideoId(url) {
  const clean = String(url || '').trim()
  const match = clean.match(
    /(?:youtu\.be\/|(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([a-zA-Z0-9_-]{11})/i
  )
  return match ? match[1] : /^[a-zA-Z0-9_-]{11}$/.test(clean) ? clean : null
}

function isCommunityPost(url) {
  return /youtube\.com\/(?:post\/|@[^/]+\/community|channel\/[^/]+\/community)/i.test(String(url || '').trim())
}

async function scrapeCommunityPost(url) {
  const res = await fetch(url, {
    headers: {
      'user-agent': UA,
      'accept-language': 'en-US,en;q=0.9'
    }
  })
  if (!res.ok) throw new Error(`Gagal membuka post (${res.status})`)

  const html = await res.text()
  const dataMatch = html.match(/var ytInitialData\s*=\s*(\{.+?\});<\/script>/s)
  let author = '-'
  let caption = ''
  let images = []

  if (dataMatch) {
    try {
      const data = JSON.parse(dataMatch[1])
      const postMatch = data?.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
        ?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents?.[0]
        ?.backstagePostThreadRenderer?.post?.backstagePostRenderer

      if (postMatch) {
        author = postMatch.authorText?.runs?.map(r => r.text).join('') || '-'
        caption = postMatch.contentText?.runs?.map(r => r.text).join('') || ''

        const att = postMatch.backstageAttachment
        if (att?.backstageImageRenderer?.image?.thumbnails) {
          const thumbs = att.backstageImageRenderer.image.thumbnails
          const last = thumbs[thumbs.length - 1]?.url
          if (last) images.push(last.replace(/=s\d+[^"'\\]*/, '=s0'))
        } else if (att?.postMultiImageRenderer?.images) {
          for (const item of att.postMultiImageRenderer.images) {
            const thumbs = item?.backstageImageRenderer?.image?.thumbnails || []
            const last = thumbs[thumbs.length - 1]?.url
            if (last) images.push(last.replace(/=s\d+[^"'\\]*/, '=s0'))
          }
        }
      }

      if (!images.length) {
        const ogImage = html.match(/<meta property="og:image" content="([^"]+)"/i)?.[1]
        if (ogImage) images.push(ogImage.replace(/=s\d+[^"']*/, '=s0'))
      }
    } catch {}
  }

  if (!caption) {
    caption = html.match(/<meta property="og:description" content="([^"]+)"/i)?.[1] || '-'
  }

  images = [...new Set(images)]
  if (!images.length) {
    throw new Error('Tidak ada gambar ditemukan di postingan tersebut.')
  }

  return {
    type: 'Community Post',
    author,
    caption,
    resolution: 'Original (HD)',
    images
  }
}

async function scrapeVideoThumb(videoId) {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`

  const oembed = await fetch(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
    { headers: { 'user-agent': UA } }
  )
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null)

  const checks = await Promise.all(
    THUMB_QUALITIES.map(async q => {
      const imgUrl = `https://i.ytimg.com/vi/${videoId}/${q.file}`
      try {
        const res = await fetch(imgUrl, {
          method: 'HEAD',
          headers: { 'user-agent': UA },
          signal: AbortSignal.timeout(5000)
        })
        return res.ok ? { quality: q.key, resolution: q.label, url: imgUrl } : null
      } catch {
        return null
      }
    })
  )

  const available = checks.filter(Boolean)
  if (!available.length) throw new Error('Thumbnail video tidak ditemukan.')

  return {
    type: 'Video Thumbnail',
    author: oembed?.author_name || '-',
    caption: oembed?.title || 'YouTube Video',
    resolution: available[0].resolution,
    images: [available[0].url]
  }
}

async function scrapeYtImage(url) {
  const clean = String(url || '').trim()
  if (isCommunityPost(clean)) {
    return scrapeCommunityPost(clean)
  }

  const videoId = extractVideoId(clean)
  if (videoId) {
    return scrapeVideoThumb(videoId)
  }

  throw new Error('URL YouTube tidak valid. Masukkan link video, shorts, atau community post.')
}

let handler = async (m, { conn, text, usedPrefix, command }) => {
  if (!text) {
    return m.reply(
      `Contoh penggunaan:\n` +
      `• ${usedPrefix + command} https://youtu.be/337-Aroj1Ew\n` +
      `• ${usedPrefix + command} https://youtube.com/post/UgkxRX2goHhxodrclx9dzECiFJRQkqgPAIAR`
    )
  }

  await m.react('✨')

  try {
    const res = await scrapeYtImage(text)
    const buffers = []

    for (const imgUrl of res.images) {
      const imgRes = await fetch(imgUrl, { headers: { 'user-agent': UA } })
      if (!imgRes.ok) continue
      buffers.push(Buffer.from(await imgRes.arrayBuffer()))
    }

    if (!buffers.length) {
      throw new Error('Gagal mengunduh gambar dari YouTube.')
    }

    const total = buffers.length
    const mainCaption = `
✿ *Type:* ${res.type}
✿ *Author:* ${res.author}
✿ *Quality:* ${res.resolution}${total > 1 ? `\n✿ *Total Slide:* ${total} gambar` : ''}
✿ *Caption:* ${res.caption}
`.trim()

    if (total === 1) {
      await conn.sendMessage(
        m.chat,
        {
          image: buffers[0],
          caption: mainCaption
        },
        { quoted: m }
      )
    } else {
      const albumMsg = await conn.sendMessage(
        m.chat,
        {
          album: {
            expectedImageCount: total,
            expectedVideoCount: 0
          }
        },
        { quoted: m }
      )

      for (let i = 0; i < total; i++) {
        await conn.sendMessage(
          m.chat,
          {
            image: buffers[i],
            caption: i === 0 ? mainCaption : undefined,
            albumParentKey: albumMsg.key
          }
        )
      }
    }

    await m.react('✅')
  } catch (e) {
    console.error('[ytimg error]', e)
    await m.react('❌')
    m.reply(`❌ Terjadi kesalahan: ${e.message}`)
  }
}

handler.help = ['ytimg <url>', 'ytpost <url>']
handler.tags = ['downloader']
handler.command = /^(ytimg|ytpost|ytthumb)$/i
handler.limit = true

export default handler