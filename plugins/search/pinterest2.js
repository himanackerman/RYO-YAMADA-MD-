import axios from 'axios'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  if (!text?.trim()) {
    return m.reply(
      `Masukkan kata kunci pencarian.\n\nContoh: *${usedPrefix + command} ryo yamada anime*`
    )
  }

  await m.react('🕒')

  try {
    const query = text.trim()
    const url = `https://api-faa.my.id/faa/pinterest?q=${encodeURIComponent(query)}`
    const { data } = await axios.get(url, { timeout: 15000 })
    const rawResults = Array.isArray(data?.result) ? data.result : []

    if (!rawResults.length) {
      await m.react('❌')
      return m.reply('Hasil Pinterest tidak ditemukan.')
    }

    const items = rawResults
      .filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u))
      .slice(0, 5)

    const carousel = new Carousel(conn)
      .setBody(`*Pinterest Search*\n\n*Query* : ${query}`)
      .setFooter(`${items.length} Hasil`)

    for (let i = 0; i < items.length; i++) {
      const imageUrl = items[i]
      carousel.addCard(
        await new Button(conn)
          .setTitle(`Pinterest #${i + 1}`)
          .setBody(`*Query* : ${query}`)
          .setFooter('Pinterest Search')
          .setImage(imageUrl)
          .addUrl('Open', imageUrl)
          .toCard()
      )
    }

    await carousel.send(m.chat, { quoted: m })
    await m.react('✅')
  } catch (e) {
    console.error('[Pinterest Search]', e)
    await m.react('❌')
    return m.reply('Terjadi kesalahan saat mencari gambar di Pinterest.')
  }
}

handler.help = ['pinterest2 <query>']
handler.tags = ['search']
handler.command = /^(pinterest2|pin2)$/i
handler.register = true
handler.limit = true

export default handler
