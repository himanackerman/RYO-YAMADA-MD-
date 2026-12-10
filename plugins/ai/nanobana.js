import fetch from 'node-fetch'
import tempUpload from '../../lib/scrape/tempupload.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  await m.react('✨')

  let q = m.quoted ? m.quoted : m

  if (q.mtype !== 'imageMessage') {
    return conn.reply(
      m.chat,
      `*Example :* reply gambar + ${usedPrefix + command} Ubah jadi tersenyum`,
      m
    )
  }

  if (!text) {
    return conn.reply(
      m.chat,
      `*Example :* reply gambar + ${usedPrefix + command} Ubah jadi tersenyum`,
      m
    )
  }

  let media = await q.download()
  const { url: urlGambar } = await tempUpload(media, 'image.jpg', 'image/jpeg')

  let url = `${global.APIs.faa}/faa/nano-banana?url=${encodeURIComponent(urlGambar)}&prompt=${encodeURIComponent(text)}`
  let res = await fetch(url)

  if (!res.ok) return

  let buffer = Buffer.from(await res.arrayBuffer())
  await conn.sendFile(m.chat, buffer, 'edit.png', '', m)
}

handler.help = ['editimage', 'nanobanana']
handler.tags = ['ai']
handler.command = /^(editimage|nanobanana)$/i
handler.limit = true

export default handler