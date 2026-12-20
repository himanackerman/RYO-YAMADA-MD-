import * as cheerio from 'cheerio'

const BASE_URL = 'https://www.myinstants.com'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36'

async function scrapeSounds(url) {
  const res = await fetch(url, {
    headers: { 'user-agent': UA }
  })
  if (!res.ok) throw new Error(`MyInstants error: ${res.status}`)
  const html = await res.text()
  const $ = cheerio.load(html)
  const items = []

  $('div.instant').each((_, el) => {
    const onclick = $(el).find('button.small-button').attr('onclick') || $(el).find('button').attr('onclick') || ''
    const match = onclick.match(/['"](\/media\/sounds\/[^'"]+)['"]/)
    if (!match) return
    const name = $(el).find('.instant-link').text().trim() || 'soundmeme'
    items.push({
      name,
      sound: `${BASE_URL}${match[1]}`
    })
  })

  return items
}

async function sendSoundAudio(conn, m, item) {
  if (!item?.sound) throw new Error('Link audiona euweuh.')
  const res = await fetch(item.sound, {
    headers: { 'user-agent': UA }
  })
  if (!res.ok) throw new Error(`Gagal ngunduh audio (${res.status})`)
  const buffer = Buffer.from(await res.arrayBuffer())

  await conn.sendMessage(m.chat, {
    audio: buffer,
    mimetype: 'audio/mpeg',
    fileName: `${item.name || 'soundmeme'}.mp3`,
    ptt: false
  }, { quoted: m })
}

let handler = async (m, { conn, text }) => {
  await m.react('🕒')

  try {
    const query = (text || '').trim()

    if (query) {
      const results = await scrapeSounds(`${BASE_URL}/en/search/?name=${encodeURIComponent(query)}`)

      if (!results.length) {
        await m.react('❌')
        return m.reply(`❌ Sound meme *"${query}"* teu kapanggih.`)
      }

      await sendSoundAudio(conn, m, results[0])
      await m.react('✅')
      return
    }

    const results = await scrapeSounds(`${BASE_URL}/en/index/id/`)

    if (!results.length) {
      await m.react('❌')
      return m.reply('❌ Gagal nyokot sound meme random.')
    }

    const picked = results[Math.floor(Math.random() * results.length)]
    await sendSoundAudio(conn, m, picked)
    await m.react('✅')
  } catch (e) {
    console.error('[soundmeme error]', e)
    await m.react('❌')
    throw e.message || String(e)
  }
}

handler.help = ['soundmeme [query]']
handler.tags = ['sound']
handler.command = /^soundmeme$/i
handler.limit = true

export default handler
