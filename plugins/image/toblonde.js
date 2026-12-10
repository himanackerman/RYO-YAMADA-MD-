import fetch from 'node-fetch'
import tempUpload from '../../lib/scrape/tempupload.js'

let handler = async (m, { conn }) => {
  await m.react('✨')

  let q = m.quoted
  if (!q) {
    return conn.sendMessage(
      m.chat,
      { text: 'ℹ️ Cara pakai:\nReply gambar lalu ketik *.toblonde*' },
      { quoted: global.fkontak }
    )
  }

  let mime = (q.msg || q).mimetype || ''
  if (!mime.startsWith('image/')) {
    return conn.sendMessage(
      m.chat,
      { text: 'ℹ️ Cara pakai:\nReply gambar lalu ketik *.toblonde*' },
      { quoted: global.fkontak }
    )
  }

  let buffer = await q.download().catch(() => null)
  if (!buffer) return

  let ext = mime.split('/')[1]?.split(';')[0] || 'png'

  try {
    const { url: srcUrl } = await tempUpload(buffer, `toblonde.${ext}`, mime)

    let apiUrl = `https://api-faa.my.id/faa/toblonde?url=${encodeURIComponent(srcUrl)}`
    let res = await fetch(apiUrl)
    if (!res.ok) throw 'API error'

    let resultBuffer = await res.buffer()

    await conn.sendMessage(
      m.chat,
      {
        image: resultBuffer,
        caption: '✨ To Blonde'
      },
      { quoted: global.fkontak }
    )
  } catch (e) {
    console.error(e)
    await conn.sendMessage(
      m.chat,
      { text: '❌ Gagal memproses gambar' },
      { quoted: global.fkontak }
    )
  }
}

handler.help = ['toblonde']
handler.tags = ['image']
handler.command = /^toblonde$/i
handler.limit = true

export default handler