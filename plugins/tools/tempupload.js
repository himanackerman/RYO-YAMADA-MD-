import { tempUpload } from '../../lib/scrape/tempupload.js'

function parseExpireText(text) {
  const raw = (text || '').trim().toLowerCase()
  if (!raw) return 3600

  const match = raw.match(/^(\d+)\s*([smhjdh]?)$/i)
  if (!match) return 3600

  const value = Number(match[1])
  const unit = match[2] || 'm'
  if (unit === 's') return value
  if (unit === 'm') return value * 60
  if (unit === 'h' || unit === 'j') return value * 3600
  if (unit === 'd') return value * 86400
  return 3600
}

function formatDuration(seconds) {
  if (!seconds) return 'Tanpa batas otomatis'
  if (seconds >= 3600) {
    const h = Math.round((seconds / 3600) * 10) / 10
    return `${h} jam`
  }
  const m = Math.max(1, Math.round(seconds / 60))
  return `${m} menit`
}

const handler = async (m, { conn, text, usedPrefix, command }) => {
  const q = m.quoted || m
  const mime = (q.msg || q).mimetype || ''

  if (!mime) {
    return m.reply(
      `Reply/kirim media dengan perintah *${usedPrefix + command}* [durasi]\n` +
      `Contoh: *${usedPrefix + command} 1h* atau *${usedPrefix + command} 24h* (maks 48h)`
    )
  }

  await m.react('🕒')

  try {
    const buffer = await q.download()
    if (!buffer?.length) throw new Error('Gagal mengunduh media')

    const ext = mime.split('/')[1]?.split(';')[0] || 'bin'
    const filename = q.fileName || `upload_${Date.now()}.${ext}`
    const expire = parseExpireText(text)

    const res = await tempUpload(buffer, filename, mime, { expire })

    await m.react('✅')
    return await conn.sendMessage(
      m.chat,
      {
        text:
          `✨ *Temporary Upload Berhasil!*\n\n` +
          `✿ Provider : ${res.provider}\n` +
          `✿ Expired  : ${formatDuration(res.expiresIn)}\n` +
          `✿ Link     : ${res.url}`
      },
      { quoted: m }
    )
  } catch (e) {
    console.error('Temp upload error:', e)
    await m.react('❌')
    return m.reply(`❌ Gagal upload file.\nReason: ${e?.message || e}`)
  }
}

handler.help = ['tempupload [durasi]', 'tmpfiles [durasi]']
handler.tags = ['tools']
handler.command = /^(tempupload|tmpupload|tmpfiles|tmpup)$/i
handler.limit = false

export default handler
