import axios from 'axios'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  if (!text) {
    return m.reply(`Contoh: ${usedPrefix + command} Swim chase atlantic`)
  }

  await m.react('🕒')

  try {
    const url = `${global.APIs.nexray}/search/applemusic?q=${encodeURIComponent(text.trim())}`
    const { data } = await axios.get(url, { timeout: 20000 })

    if (!data?.status || !Array.isArray(data?.result) || !data.result.length) {
      await m.react('❌')
      return m.reply('Hasil tidak ditemukan di Apple Music.')
    }

    const items = data.result.slice(0, 10)
    const listText = items
      .map(
        (item, i) =>
          `${i + 1}. *${item.title || '-'}*\n   ${item.subtitle || '-'}\n   ${item.link || '-'}`
      )
      .join('\n\n')

    const caption = `✿ *Apple Music Search*\n✿ *Query:* ${text.trim()}\n\n${listText}`
    const firstImage = items.find((item) => item.image)?.image

    if (firstImage) {
      await conn.sendMessage(m.chat, { image: { url: firstImage }, caption }, { quoted: m })
    } else {
      await m.reply(caption)
    }

    await m.react('✅')
  } catch (err) {
    await m.react('❌')
    return m.reply(`Gagal mencari di Apple Music: ${err?.message || err}`)
  }
}

handler.help = ['aplemusicsearch <query>']
handler.tags = ['search']
handler.command = /^(aplemusicsearch|applemusicsearch)$/i
handler.limit = true

export default handler
