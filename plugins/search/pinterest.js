import axios from 'axios'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const input = (m.quoted ? m.quoted.text : text)?.trim()

  if (!input) {
    return m.reply(`Mau cari apa di Pinterest?\n\n*Contoh:* ${usedPrefix + command} ryo yamada`)
  }

  await m.reply('Sedang mencari gambar Pinterest...')

  try {
    const url = `https://api-faa.my.id/faa/pinterest?q=${encodeURIComponent(input)}`
    const { data } = await axios.get(url, { timeout: 15000 })
    const rawResults = Array.isArray(data?.result) ? data.result : []

    if (!rawResults.length) {
      return m.reply('Tidak ada hasil ditemukan di Pinterest.')
    }

    const sliceResults = rawResults
      .filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u))
      .slice(0, 10)

    const albumTasks = sliceResults.map(async (imgUrl) => {
      try {
        const res = await axios.get(imgUrl, { responseType: 'arraybuffer', timeout: 15000 })
        return {
          image: Buffer.from(res.data),
          caption: `*\`Pinterest Result\`*\n\n✿ Query : ${input}\n✿ Link : ${imgUrl}`
        }
      } catch {
        return null
      }
    })

    const downloaded = await Promise.all(albumTasks)
    const album = downloaded.filter(Boolean)

    if (!album.length) {
      return m.reply('Gagal mengunduh gambar dari Pinterest.')
    }

    if (album.length >= 2) {
      return await conn.sendAlbum(m.chat, album, { quoted: m, delay: 1000 })
    } else {
      return await conn.sendMessage(m.chat, album[0], { quoted: m })
    }
  } catch (err) {
    console.error('Pinterest Search Error:', err)
    m.reply('Terjadi kesalahan saat mencari gambar di Pinterest.')
  }
}

handler.command = /^(pinterest|pin)$/i
handler.help = ['pinterest <query>']
handler.tags = ['search']
handler.register = true
handler.limit = true

export default handler
