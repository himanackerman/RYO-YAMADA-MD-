import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import {
  CallStatus,
  StreamType,
  VideoStreamType,
  createAudioPlayer,
  createAudioResource,
  createVideoPlayer,
  createVideoResource,
  entersState
} from 'baileys-voip'

function resolveTargetJid(raw) {
  const s = String(raw || '').trim()
  if (!s) return null
  if (s.includes('@')) return s
  const digits = s.replace(/\D/g, '')
  return digits ? `${digits}@s.whatsapp.net` : null
}

let handler = async (m, { conn, text, usedPrefix, command }) => {
  if (!conn.calls) {
    return m.reply('Call manager belum siap. Pastikan bot sudah terhubung.')
  }

  const mime = m.quoted?.mimetype || ''
  if (!m.quoted || !/video/.test(mime)) {
    return m.reply(
      `Reply sebuah video dengan perintah:\n${usedPrefix + command} <nomor/jid>`
    )
  }

  const targetArg = (text || '').trim() || (!m.isGroup ? m.chat : m.quoted.sender)
  const targetJid = resolveTargetJid(targetArg)
  if (!targetJid) {
    return m.reply('Target nomor/JID tidak valid.')
  }

  await m.react('🕒')
  const videoBuf = await m.quoted.download()
  if (!videoBuf || !Buffer.isBuffer(videoBuf)) {
    return m.reply('Gagal mengunduh video.')
  }

  const tmpDir = path.join(process.cwd(), 'tmp')
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true })
  const tmpFile = path.join(tmpDir, `callvid-${crypto.randomBytes(6).toString('hex')}.mp4`)
  fs.writeFileSync(tmpFile, videoBuf)

  let call
  try {
    call = await conn.calls.place(targetJid, { video: true })
    await m.reply(`📹 Memanggil video ke ${targetJid}...\nMenunggu diangkat (maks 45 detik).`)

    await entersState(call, CallStatus.Active, 45000)

    const audioPlayer = createAudioPlayer()
    const videoPlayer = createVideoPlayer()
    const audioRes = createAudioResource(tmpFile, { inputType: StreamType.Arbitrary })
    const videoRes = createVideoResource(tmpFile, {
      inputType: VideoStreamType.Arbitrary,
      width: 640,
      height: 360
    })

    call.subscribe(audioPlayer)
    call.subscribe(videoPlayer)
    audioPlayer.play(audioRes)
    videoPlayer.play(videoRes)

    const cleanup = () => {
      try { audioPlayer.stop(true) } catch {}
      try { videoPlayer.stop(true) } catch {}
      if (fs.existsSync(tmpFile)) {
        try { fs.unlinkSync(tmpFile) } catch {}
      }
    }

    call.once('ended', cleanup)
    videoPlayer.once('idle', () => {
      // Biarkan call tetap hidup atau bersihkan file temp setelah selesai
      if (fs.existsSync(tmpFile)) {
        try { fs.unlinkSync(tmpFile) } catch {}
      }
    })

    return m.reply(`▶️ Memutar video ke call \`${call.id}\`.`)
  } catch (err) {
    if (fs.existsSync(tmpFile)) {
      try { fs.unlinkSync(tmpFile) } catch {}
    }
    try { await call?.end?.() } catch {}
    return m.reply(`Video call gagal: ${err?.message || err}`)
  }
}

handler.help = ['callvid <nomor/jid>']
handler.tags = ['owner']
handler.command = /^(callvid|callvideo)$/i
handler.owner = true

export default handler
