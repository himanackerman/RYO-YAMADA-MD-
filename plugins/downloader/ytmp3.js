import { downloadYoutube, fetchYoutubeMediaBuffer, searchYoutube } from '../../lib/scrape/youtube.js'

let handler = async (m, { conn, text }) => {
  if (!text) throw `Contoh:
.ytmp3 https://youtube.com/watch?v=337-Aroj1Ew
.ytmp3 dj 30 detik`

  await m.react('🕒')

  try {
    let url = text.trim()

    if (!/^https?:\/\//i.test(url)) {
      const videos = await searchYoutube(url)
      const video = videos[0]
      if (!video) throw 'Video tidak ditemukan.'
      url = video.url
    }

    const data = await downloadYoutube(url, 'audio', '128')

    if (!data?.downloadUrl) {
      throw new Error('Gagal mendapatkan file audio.')
    }

    const { buffer } = await fetchYoutubeMediaBuffer(data.downloadUrl, data.headers)

    await conn.sendMessage(m.chat, {
      audio: buffer,
      mimetype: 'audio/mpeg',
      fileName: `${data.title || 'audio'}.mp3`,
      ptt: false
    }, { quoted: m })

    await m.react('✅')
  } catch (e) {
    console.error(e)
    await m.react('❌')
    throw e.message || 'Terjadi kesalahan saat mengunduh audio.'
  }
}

handler.help = ['ytmp3']
handler.tags = ['downloader']
handler.command = /^ytmp3$/i
handler.limit = true

export default handler
