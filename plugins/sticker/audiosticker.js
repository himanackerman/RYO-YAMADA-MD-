import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { addExif } from '../../lib/core/sticker.js'

const execFileAsync = promisify(execFile)
const sessions = new Map()

async function imageToWebp(inputBuf) {
  return await sharp(inputBuf)
    .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 80 })
    .toBuffer()
}

async function getDuration(filePath) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath
    ])
    const sec = parseFloat(stdout.trim())
    return Number.isFinite(sec) && sec > 0 ? Math.min(sec, 25) : 25
  } catch {
    return 25
  }
}

const MAX_BYTES = 980 * 1024

async function videoToWebp(inputBuf) {
  const id = randomBytes(6).toString('hex')
  const inFile = path.join(os.tmpdir(), `sav-in-${id}.mp4`)
  const outFile = path.join(os.tmpdir(), `sav-out-${id}.webp`)
  await fs.writeFile(inFile, inputBuf)
  try {
    const dur = await getDuration(inFile)
    const presets = dur > 10
      ? [
          { size: 320, fps: 8, q: 35 },
          { size: 256, fps: 7, q: 25 },
          { size: 200, fps: 6, q: 15 },
          { size: 160, fps: 5, q: 10 },
          { size: 128, fps: 4, q: 8 }
        ]
      : [
          { size: 512, fps: 15, q: 55 },
          { size: 320, fps: 12, q: 40 },
          { size: 256, fps: 8, q: 25 },
          { size: 200, fps: 6, q: 15 }
        ]

    let buf = null
    for (const p of presets) {
      await execFileAsync('ffmpeg', [
        '-y',
        '-i', inFile,
        '-t', String(dur),
        '-vf', `scale=${p.size}:${p.size}:force_original_aspect_ratio=decrease,fps=${p.fps},pad=${p.size}:${p.size}:-1:-1:color=0x00000000`,
        '-vcodec', 'libwebp',
        '-lossless', '0',
        '-compression_level', '6',
        '-q:v', String(p.q),
        '-loop', '0',
        '-an',
        '-r', String(p.fps),
        outFile
      ])
      buf = await fs.readFile(outFile)
      if (buf.length <= MAX_BYTES) break
    }
    return buf
  } finally {
    await fs.unlink(inFile).catch(() => {})
    await fs.unlink(outFile).catch(() => {})
  }
}

async function toOpusOgg(inputBuf, ext = 'mp3', maxSec = 25) {
  const id = randomBytes(6).toString('hex')
  const inFile = path.join(os.tmpdir(), `sa-in-${id}.${ext}`)
  const outFile = path.join(os.tmpdir(), `sa-out-${id}.ogg`)
  await fs.writeFile(inFile, inputBuf)
  try {
    let buf = null
    for (const bitrate of ['32k', '24k', '16k']) {
      await execFileAsync('ffmpeg', [
        '-y',
        '-i', inFile,
        '-vn',
        '-t', String(maxSec),
        '-af', 'aresample=async=1',
        '-c:a', 'libopus',
        '-b:a', bitrate,
        '-ar', '48000',
        '-ac', '1',
        '-vbr', 'on',
        '-application', 'voip',
        outFile
      ])
      buf = await fs.readFile(outFile)
      if (buf.length <= MAX_BYTES) break
    }
    return buf
  } finally {
    await fs.unlink(inFile).catch(() => {})
    await fs.unlink(outFile).catch(() => {})
  }
}

let handler = async (m, { conn, args, usedPrefix, command }) => {
  let [packname, ...authorArr] = (args || []).join(' ').split('|')
  packname = (packname || '').trim() || global.stickpack || 'ʀʏᴏ ʏᴀᴍᴀᴅᴀ - ᴍᴅ'
  const author = authorArr.join('|').trim() || global.stickauth || 'ʙʏ ʜɪʟᴍᴀɴ'

  const q = m.quoted || m
  const mime = q.mimetype || q.msg?.mimetype || ''

  if (!/webp|image|video|audio/i.test(mime)) {
    return m.reply(
      `✿ *Audio Sticker*\n\n` +
      `• Reply *stiker / gambar* lalu ketik ${usedPrefix + command}\n` +
      `  kemudian reply *audio / VN / video* lalu ketik ${usedPrefix + command}\n` +
      `• Atau langsung reply/kirim *video* dengan caption ${usedPrefix + command}\n` +
      `• Custom WM: ${usedPrefix + command} packname|author`
    )
  }

  const key = `${m.chat}:${m.sender}`

  if (/webp/i.test(mime) || (/image/i.test(mime) && !/gif/i.test(mime))) {
    await m.react('🕒')
    try {
      const rawBuf = await q.download()
      if (!rawBuf) throw new Error('Gagal mengunduh media.')
      const stickerBuf = /webp/i.test(mime) ? rawBuf : await imageToWebp(rawBuf)
      sessions.set(key, stickerBuf)
      await m.react('✅')
      return m.reply(`✅ Gambar/stiker disimpan! Sekarang reply *audio / VN / video* lalu ketik *${usedPrefix + command}*.`)
    } catch (e) {
      await m.react('❌')
      return m.reply(`❌ Gagal memproses gambar/stiker: ${e?.message || e}`)
    }
  }

  if (/video/i.test(mime)) {
    await m.react('🕒')
    try {
      const mediaBuf = await q.download()
      if (!mediaBuf) throw new Error('Gagal mengunduh video.')

      let stickerBuf = sessions.get(key)
      const isVideoSticker = !stickerBuf
      if (isVideoSticker) {
        stickerBuf = await videoToWebp(mediaBuf)
      }
      const soundBuf = await toOpusOgg(mediaBuf, 'mp4', 25)
      stickerBuf = await addExif(stickerBuf, packname, author)

      await conn.sendMessage(
        m.chat,
        { sticker: stickerBuf, sound: soundBuf },
        { quoted: m }
      )
      sessions.delete(key)
      await m.react('✅')
    } catch (e) {
      await m.react('❌')
      return m.reply(`❌ Gagal kirim audio sticker: ${e?.message || e}`)
    }
    return
  }

  if (/audio/i.test(mime)) {
    const stickerBuf = sessions.get(key)
    if (!stickerBuf) {
      return m.reply(`Belum ada stiker/gambar tersimpan. Reply dulu *stiker / gambar* dengan *${usedPrefix + command}*.`)
    }

    await m.react('🕒')
    try {
      const mediaBuf = await q.download()
      if (!mediaBuf) throw new Error('Gagal mengunduh audio.')
      const ext = /ogg/i.test(mime) ? 'ogg' : 'mp3'
      const soundBuf = await toOpusOgg(mediaBuf, ext)
      const wmSticker = await addExif(stickerBuf, packname, author)

      await conn.sendMessage(
        m.chat,
        { sticker: wmSticker, sound: soundBuf },
        { quoted: m }
      )
      sessions.delete(key)
      await m.react('✅')
    } catch (e) {
      await m.react('❌')
      return m.reply(`❌ Gagal kirim audio sticker: ${e?.message || e}`)
    }
  }
}

handler.help = ['audiosticker [pack|author]']
handler.tags = ['sticker']
handler.command = /^(audiosticker|stikeraudio|stickeraudio|sa|saudio)$/i
handler.limit = true

export default handler
