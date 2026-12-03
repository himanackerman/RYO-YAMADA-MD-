import { scrapeSpotify } from '../../lib/scrape/spotidown.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  if (!text) {
    return m.reply(`Contoh:
${usedPrefix + command} Swim Chase Atlantic
${usedPrefix + command} https://open.spotify.com/track/3M0lSi5WW79CXQamgSBIjx`)
  }

  await m.react('🕒')

  try {
    const data = await scrapeSpotify(text.trim())
    if (!data?.download?.mp3) {
      await m.react('❌')
      return m.reply('❌ Lagu tidak ditemukan atau gagal mengunduh lagu.')
    }

    const title = data.title || 'Spotify Audio'
    const caption = `*\`Spotify Downloader\`*

✿ Title : ${title}
✿ Artist : ${data.artist || '-'}
✿ Album : ${data.album || '-'}
✿ Duration : ${data.duration || '-'}
✿ Release : ${data.releaseYear || '-'}`

    const coverUrl = data.download.coverHd || data.cover
    if (coverUrl) {
      await conn.sendMessage(
        m.chat,
        {
          image: { url: coverUrl },
          caption
        },
        { quoted: m }
      )
    } else {
      await m.reply(caption)
    }

    const audioRes = await fetch(data.download.mp3)
    if (!audioRes.ok) throw new Error(`Gagal mengunduh audio (${audioRes.status})`)
    const audioBuffer = Buffer.from(await audioRes.arrayBuffer())

    await conn.sendMessage(
      m.chat,
      {
        audio: audioBuffer,
        mimetype: 'audio/mpeg',
        fileName: `${title.replace(/[\\/:*?"<>|]/g, '_')}.mp3`
      },
      { quoted: m }
    )

    await m.react('✅')
  } catch (e) {
    console.error('[spotify error]', e)
    await m.react('❌')
    m.reply('❌ Terjadi kesalahan.')
  }
}

handler.help = ['spotify <judul/url>']
handler.tags = ['downloader']
handler.command = /^(spotify|spotifydl|spotifymp3)$/i
handler.register = true
handler.limit = true

export default handler