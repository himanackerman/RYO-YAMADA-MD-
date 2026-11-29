/*
 * Fitur   : upch + button
 * Type   : Plugin ESM
 * Author : Hilman
 * Channel : https://whatsapp.com/channel/0029VbAYjQgKrWQulDTYcg2K
 * 
*/

import {
  prepareWAMessageMedia,
  generateMessageIDV2,
  proto,
  downloadContentFromMessage
} from 'baileys'

import {
  writeFileSync,
  readFileSync,
  unlinkSync
} from 'fs'

import { join } from 'path'
import { tmpdir } from 'os'
import { exec, execFile } from 'child_process'
import { promisify } from 'util'
import { randomBytes } from 'crypto'
import { executeWMexQuery } from 'baileys/lib/Socket/mex.js'

ensureAudioStickerPatched()

const execFileAsync = promisify(execFile)

function saveAudioStickerCache(id, entry) {
  if (!id || !entry?.stickerBuffer || !entry?.audioBuffer) return
  globalThis.__audioStickerCache = globalThis.__audioStickerCache || new Map()
  globalThis.__audioStickerCache.set(id, entry)
  if (globalThis.__audioStickerCache.size > 50) {
    const oldest = globalThis.__audioStickerCache.keys().next().value
    globalThis.__audioStickerCache.delete(oldest)
  }
}

async function videoToAudioStickerData(videoBuffer) {
  const tmpId = randomBytes(6).toString('hex')
  const inPath = join(tmpdir(), `upch_as_${tmpId}.mp4`)
  const webpPath = join(tmpdir(), `upch_as_${tmpId}.webp`)
  const oggPath = join(tmpdir(), `upch_as_${tmpId}.ogg`)

  try {
    writeFileSync(inPath, videoBuffer)

    const profiles = [[10, 50], [8, 36], [6, 24], [5, 16]]
    let stickerBuffer = null
    for (const [fps, qv] of profiles) {
      await execFileAsync('ffmpeg', [
        '-y', '-i', inPath, '-t', '25',
        '-vf', `fps=${fps},scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1`,
        '-c:v', 'libwebp', '-lossless', '0', '-compression_level', '6', '-q:v', String(qv), '-loop', '0', '-preset', 'picture', '-an', '-vsync', '0',
        webpPath
      ])
      stickerBuffer = readFileSync(webpPath)
      if (stickerBuffer.length <= 880 * 1024) break
    }

    const { stderr } = await execFileAsync('ffmpeg', [
      '-y', '-i', inPath, '-vn', '-map', '0:a:0', '-t', '25',
      '-af', 'aresample=48000:async=1:first_pts=0',
      '-c:a', 'libopus', '-b:a', '48k', '-vbr', 'on', '-compression_level', '10',
      '-ac', '1', '-ar', '48000', '-application', 'audio', '-avoid_negative_ts', 'make_zero', '-f', 'ogg',
      oggPath
    ])
    const audioBuffer = readFileSync(oggPath)
    const matches = [...String(stderr || '').matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)]
    const last = matches[matches.length - 1]
    const sec = last ? Math.round(Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3])) : 5

    return {
      stickerBuffer,
      audioBuffer,
      isAnimated: true,
      audioSeconds: Math.max(1, Math.min(25, sec || 5)),
      waveform: Buffer.alloc(64).map(() => Math.floor(Math.random() * 100))
    }
  } finally {
    try { unlinkSync(inPath) } catch {}
    try { unlinkSync(webpPath) } catch {}
    try { unlinkSync(oggPath) } catch {}
  }
}

const TYPE_LABELS = {
  text: 'Teks',
  image: 'Gambar / Foto',
  video: 'Video',
  audio: 'Audio / Voice Note',
  sticker: 'Stiker',
  audiosticker: 'Stiker Audio'
}

function readVarint(buf, pos) {
  let val = 0
  let shift = 0
  while (pos < buf.length) {
    const b = buf[pos++]
    val |= (b & 0x7f) << shift
    if ((b & 0x80) === 0) return [val >>> 0, pos]
    shift += 7
  }
  return [val >>> 0, pos]
}

function extractLengthDelimitedField(buf, targetTag) {
  let pos = 0
  while (pos < buf.length) {
    const [tag, afterTag] = readVarint(buf, pos)
    pos = afterTag
    const wire = tag & 7
    if (wire === 0) {
      [, pos] = readVarint(buf, pos)
    } else if (wire === 1) {
      pos += 8
    } else if (wire === 2) {
      const [len, afterLen] = readVarint(buf, pos)
      const end = afterLen + len
      if (tag === targetTag && end <= buf.length) {
        return buf.subarray(afterLen, end)
      }
      pos = end
    } else if (wire === 5) {
      pos += 4
    } else {
      break
    }
  }
  return null
}

function ensureAudioStickerPatched() {
  const M = proto?.Message
  if (!M) return

  if (!M.__audioStickerPatchedV3) {
    if (M.StickerMessage) {
      const prevStickerEncode = M.StickerMessage.encode
      M.StickerMessage.encode = function (message, writer) {
        const audio = message?.audioMessage
        if (audio && Object.prototype.hasOwnProperty.call(message, 'audioMessage')) {
          delete message.audioMessage
        }
        const w = prevStickerEncode.call(this, message, writer)
        if (audio && M.AudioMessage) {
          message.audioMessage = audio
          M.AudioMessage.encode(audio, w.uint32(210).fork()).ldelim()
        }
        return w
      }
    }

    const prevMsgEncode = M.encode
    M.encode = function (message, writer) {
      const asm = message?.audioStickerMessage
      if (asm) {
        if (Object.prototype.hasOwnProperty.call(message, 'stickerMessage')) {
          delete message.stickerMessage
        }
        if (Object.prototype.hasOwnProperty.call(message, 'audioStickerMessage')) {
          delete message.audioStickerMessage
        }
      }
      const w = prevMsgEncode.call(this, message, writer)
      if (asm && M.FutureProofMessage) {
        message.audioStickerMessage = asm
        M.FutureProofMessage.encode(asm, w.uint32(1074).fork()).ldelim()
      }
      return w
    }

    M.__audioStickerPatchedV3 = true
  }

  if (!M.__audioStickerDecodePatched) {
    if (M.StickerMessage?.decode) {
      const prevStickerDecode = M.StickerMessage.decode
      M.StickerMessage.decode = function (r, l, e) {
        const buf = r instanceof Uint8Array ? r : r?.buf
        const startPos = r instanceof Uint8Array ? 0 : (r?.pos ?? 0)
        const m = prevStickerDecode.call(this, r, l, e)
        if (buf instanceof Uint8Array && M.AudioMessage && !m.audioMessage) {
          const endPos = r instanceof Uint8Array ? (l === undefined ? buf.length : l) : (r?.pos ?? buf.length)
          const rawAudio = extractLengthDelimitedField(buf.subarray(startPos, endPos), 210)
          if (rawAudio) {
            try {
              m.audioMessage = M.AudioMessage.decode(rawAudio)
            } catch {}
          }
        }
        return m
      }
    }

    if (M.decode) {
      const prevMsgDecode = M.decode
      M.decode = function (r, l, e) {
        const buf = r instanceof Uint8Array ? r : r?.buf
        const startPos = r instanceof Uint8Array ? 0 : (r?.pos ?? 0)
        const m = prevMsgDecode.call(this, r, l, e)
        if (buf instanceof Uint8Array && M.FutureProofMessage && !m.audioStickerMessage) {
          const endPos = r instanceof Uint8Array ? (l === undefined ? buf.length : l) : (r?.pos ?? buf.length)
          const rawAsm = extractLengthDelimitedField(buf.subarray(startPos, endPos), 1074)
          if (rawAsm) {
            try {
              m.audioStickerMessage = M.FutureProofMessage.decode(rawAsm)
            } catch {}
          }
        }
        return m
      }
    }

    M.__audioStickerDecodePatched = true
  }
}

async function downloadFromNode(mediaObj, mediaType) {
  const stream = await downloadContentFromMessage(mediaObj, mediaType)
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

global.upchDrafts = global.upchDrafts || new Map()

setInterval(() => {
  const now = Date.now()
  for (const [id, draft] of global.upchDrafts.entries()) {
    if (now - draft.createdAt > 10 * 60 * 1000) {
      global.upchDrafts.delete(id)
    }
  }
}, 60 * 1000)

const getRandom = (ext) => `${Math.floor(Math.random() * 10000)}${ext}`

const convertToOpus = (inPath, outPath) =>
  new Promise((resolve, reject) => {
    exec(
      `ffmpeg -y -i "${inPath}" -c:a libopus "${outPath}"`,
      (err, _, stderr) => {
        if (err) {
          console.error('[upch opus error]', stderr)
          reject(err)
        } else {
          resolve()
        }
      }
    )
  })

async function getAdminChannels(conn) {
  try {
    const result = await executeWMexQuery(
      {},
      '6388546374527196',
      'xwa2_newsletter_subscribed',
      conn.query,
      conn.generateMessageTag
    )

    const list = Array.isArray(result) ? result : (result?.newsletters || [])

    const adminChannels = list.filter(ch => {
      const role = (
        ch?.viewer_metadata?.role ||
        ch?.role ||
        ch?.thread_metadata?.viewer_metadata?.role ||
        ''
      ).toUpperCase()

      return role === 'ADMIN' || role === 'OWNER'
    }).map(ch => {
      const id = ch.id || ch.jid
      const name = ch.thread_metadata?.name?.text || ch.name || 'Saluran WhatsApp'
      const role = (ch?.viewer_metadata?.role || ch?.role || 'ADMIN').toUpperCase()
      const subscribers = ch.thread_metadata?.subscribers_count || ch.subscribers || 0

      return { id, name, role, subscribers }
    })

    if (!adminChannels.length && global.ch && global.ch.endsWith('@newsletter')) {
      adminChannels.push({
        id: global.ch,
        name: global.chname || 'Saluran Utama (Setting)',
        role: 'OWNER/ADMIN',
        subscribers: '-'
      })
    }

    return adminChannels
  } catch (err) {
    console.error('[upch getAdminChannels error]:', err.message)

    if (global.ch && global.ch.endsWith('@newsletter')) {
      return [{
        id: global.ch,
        name: global.chname || 'Saluran Utama (Setting)',
        role: 'OWNER/ADMIN',
        subscribers: '-'
      }]
    }

    return []
  }
}

async function sendToChannel(conn, targetJid, draft) {
  const { type, buffer, caption, mime } = draft

  if (type === 'text') {
    return await conn.sendMessage(targetJid, { text: caption })
  }

  if (type === 'audiosticker') {
    ensureAudioStickerPatched()

    const preparedSticker = await prepareWAMessageMedia(
      { sticker: buffer, isAnimated: Boolean(draft.isAnimated) },
      { upload: conn.waUploadToServer, jid: '@newsletter' }
    )

    const { audioMessage } = await prepareWAMessageMedia(
      { audio: draft.audioBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true },
      { upload: conn.waUploadToServer, jid: '@newsletter' }
    )

    audioMessage.ptt = true
    audioMessage.mimetype = 'audio/ogg; codecs=opus'
    audioMessage.seconds = draft.audioSeconds || 5
    if (!audioMessage.waveform || !audioMessage.waveform.length) {
      audioMessage.waveform = draft.waveform || Buffer.alloc(64).map(() => Math.floor(Math.random() * 100))
    }

    preparedSticker.stickerMessage.isAnimated = Boolean(draft.isAnimated)
    preparedSticker.stickerMessage.audioMessage = audioMessage

    const payload = {
      audioStickerMessage: { message: preparedSticker },
      messageContextInfo: { messageSecret: randomBytes(32) }
    }

    const node = {
      tag: 'message',
      attrs: {
        to: targetJid,
        id: generateMessageIDV2(),
        type: 'media'
      },
      content: [
        {
          tag: 'plaintext',
          attrs: { mediatype: 'sticker' },
          content: proto.Message.encode(payload).finish()
        }
      ]
    }

    const res = await conn.query(node)
    if (caption) {
      await conn.sendMessage(targetJid, { text: caption })
    }
    return res
  }

  if (type === 'sticker') {
    const res = await conn.sendMessage(targetJid, {
      sticker: buffer
    })
    if (caption) {
      await conn.sendMessage(targetJid, {
        text: caption
      })
    }
    return res
  }

  let mediaObj = {}
  let mediatype = ''

  if (type === 'image') {
    mediaObj = {
      image: buffer,
      caption: caption || ''
    }
    mediatype = 'image'
  }

  if (type === 'video') {
    mediaObj = {
      video: buffer,
      caption: caption || '',
      mimetype: mime || 'video/mp4'
    }
    mediatype = 'video'
  }

  if (type === 'audio') {
    const inPath = join(tmpdir(), getRandom('.mp3'))
    const outPath = join(tmpdir(), getRandom('.ogg'))

    try {
      writeFileSync(inPath, buffer)
      await convertToOpus(inPath, outPath)
      const opusBuffer = readFileSync(outPath)
      const waveform = Buffer.alloc(64).map(() => Math.floor(Math.random() * 100))

      mediaObj = {
        audio: opusBuffer,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: true,
        waveform
      }
      mediatype = 'audio'
    } catch {
      mediaObj = {
        audio: buffer,
        mimetype: mime || 'audio/mp4',
        ptt: true
      }
      mediatype = 'audio'
    } finally {
      try { unlinkSync(inPath) } catch {}
      try { unlinkSync(outPath) } catch {}
    }
  }

  try {
    const msg = await prepareWAMessageMedia(
      mediaObj,
      {
        upload: conn.waUploadToServer,
        jid: '@newsletter'
      }
    )

    const node = {
      tag: 'message',
      attrs: {
        to: targetJid,
        id: generateMessageIDV2(),
        type: 'media'
      },
      content: [
        {
          tag: 'plaintext',
          attrs: { mediatype },
          content: await proto.Message.encode(msg).finish()
        }
      ]
    }

    return await conn.query(node)
  } catch (err) {
    return await conn.sendMessage(targetJid, mediaObj)
  }
}

let handler = async (m, { conn, text, command, usedPrefix, isOwner }) => {
  if (!isOwner) {
    return m.reply(
      `*\`Upload Channel WhatsApp\`*\n\n` +
      `✿ Status : Akses ditolak\n` +
      `✿ Info : Khusus Owner bot`
    )
  }

  if (command === 'listch') {
    await m.react('🕒')

    const channels = await getAdminChannels(conn)

    if (!channels.length) {
      await m.react('❌')
      return m.reply(
        `*\`List Channel WhatsApp\`*\n\n` +
        `✿ Status : Kosong\n` +
        `✿ Info : Bot belum menjadi Admin atau Owner di saluran manapun.`
      )
    }

    const button = new Button(conn)
      .setTitle('WhatsApp Channel List')
      .setBody(
        `*\`List Channel WhatsApp\`*\n\n` +
        `✿ Total Saluran : ${channels.length} Saluran\n` +
        `✿ Hak Akses : Admin & Owner\n\n` +
        `Pilih saluran melalui tombol di bawah untuk melihat detail atau salin ID:`
      )
      .setFooter(global.wm || 'ʀyᴏ yᴀᴍᴀᴅᴀ - ᴍᴅ')
      .addSelection('📋 Pilih Saluran')
      .makeSection('Saluran Admin & Owner')

    for (let i = 0; i < Math.min(channels.length, 50); i++) {
      const ch = channels[i]
      button.makeRow(
        `Role: ${ch.role}`,
        `${i + 1}. ${ch.name.slice(0, 24)}`,
        `Followers: ${ch.subscribers} | ID: ${ch.id}`,
        `${usedPrefix}listch_detail ${ch.id}`
      )
    }

    await button.send(m.chat, { quoted: m })
    await m.react('✅')
    return
  }

  if (command === 'listch_detail') {
    const chId = (text || '').trim()
    if (!chId) return m.reply('ID saluran tidak valid.')

    return new Button(conn)
      .setTitle('Detail Saluran')
      .setBody(
        `*\`Detail Channel WhatsApp\`*\n\n` +
        `✿ ID Saluran : \`${chId}\``
      )
      .setFooter(global.wm || 'ʀyᴏ yᴀᴍᴀᴅᴀ - ᴍᴅ')
      .addCopy('📋 Salin ID Channel', chId)
      .send(m.chat, { quoted: m })
  }

  if (command === 'upch_send') {
    const [actionOrDraftId, targetJid] = (text || '').trim().split(/\s+/)

    if (actionOrDraftId === 'cancel') {
      const draftId = targetJid
      if (draftId) global.upchDrafts.delete(draftId)
      return m.reply(
        `*\`Upload Channel WhatsApp\`*\n\n` +
        `✿ Status : Dibatalkan`
      )
    }

    const draftId = actionOrDraftId
    const draft = global.upchDrafts.get(draftId)

    if (!draft) {
      return m.reply(
        `*\`Upload Channel WhatsApp\`*\n\n` +
        `✿ Status : Gagal\n` +
        `✿ Info : Draft sudah kedaluwarsa atau tidak ditemukan. Silakan kirim ulang media/teks.`
      )
    }

    if (!targetJid || !targetJid.endsWith('@newsletter')) {
      return m.reply(
        `*\`Upload Channel WhatsApp\`*\n\n` +
        `✿ Status : Gagal\n` +
        `✿ Info : ID saluran target tidak valid`
      )
    }

    await m.react('🕒')

    try {
      await sendToChannel(conn, targetJid, draft)
      global.upchDrafts.delete(draftId)
      await m.react('✅')

      return m.reply(
        `*\`Upload Channel WhatsApp\`*\n\n` +
        `✿ Status : Berhasil diunggah\n` +
        `✿ Saluran : ${targetJid}\n` +
        `✿ Tipe : ${TYPE_LABELS[draft.type] || draft.type}`
      )
    } catch (e) {
      console.error('[upch send error]', e)
      await m.react('❌')
      return m.reply(
        `*\`Upload Channel WhatsApp\`*\n\n` +
        `✿ Status : Gagal\n` +
        `✿ Error : ${e.message}`
      )
    }
  }

  const quoted = m.quoted || m
  const mime = quoted.mimetype || quoted.msg?.mimetype || ''
  let caption = (text || quoted.caption || quoted.text || '').trim()

  let directTarget = ''
  if (caption.includes('|')) {
    const parts = caption.split('|').map(v => v.trim())
    for (const part of parts) {
      if (part.endsWith('@newsletter')) {
        directTarget = part
      }
    }
    if (directTarget) {
      caption = parts.filter(p => p !== directTarget).join(' ').trim()
    }
  }

  const cachedAudioSticker = quoted?.id ? globalThis.__audioStickerCache?.get(quoted.id) : null
  const storedRawMsg = quoted?.id ? conn.chats?.[m.chat]?.messages?.[quoted.id]?.message : null
  const rawQuotedMsg = storedRawMsg || quoted.messages || quoted.message || quoted.fakeObj?.message || {}
  const asmSticker = rawQuotedMsg?.audioStickerMessage?.message?.stickerMessage
  const plainSticker = rawQuotedMsg?.stickerMessage || (quoted.mtype === 'stickerMessage' ? quoted.msg : null)
  const audioStickerObj = asmSticker || plainSticker
  const embeddedAudioObj = audioStickerObj?.audioMessage || rawQuotedMsg?.audioStickerMessage?.message?.audioMessage || null

  const isAudioSticker = Boolean(cachedAudioSticker || (audioStickerObj && embeddedAudioObj))
  const isSticker = !isAudioSticker && (quoted.mtype === 'stickerMessage' || Boolean(quoted.message?.stickerMessage) || quoted.type === 'sticker' || /webp|sticker/i.test(mime))
  const isImage = !isAudioSticker && !isSticker && (mime.startsWith('image/') || quoted.mtype === 'imageMessage')
  const isVideo = mime.startsWith('video/') || quoted.mtype === 'videoMessage'
  const isAudio = mime.startsWith('audio/') || quoted.mtype === 'audioMessage'

  if (isSticker && /^(audiosticker|stikeraudio|stickeraudio)$/i.test(caption)) {
    return m.reply(
      `❌ Stiker yang di-reply tidak memiliki data audio (WhatsApp menghapus data audio saat stiker lama di-reply).\n\n` +
      `Untuk upload *Stiker Audio*, **reply sebuah Video** dengan \`${usedPrefix + command} audiosticker\`, atau buat stiker audio baru lewat \`.audiosticker\` lalu reply hasilnya.`
    )
  }

  if (!isAudioSticker && !isImage && !isVideo && !isAudio && !isSticker && /^(audiosticker|stikeraudio|stickeraudio)$/i.test(caption)) {
    return m.reply(
      `❌ Untuk upload *Stiker Audio*, silakan **reply sebuah Video** (maks 25 detik) dengan \`${usedPrefix + command} audiosticker\`.`
    )
  }

  if (!isAudioSticker && !isImage && !isVideo && !isAudio && !isSticker && !caption) {
    return m.reply(
      `*\`Upload Channel WhatsApp\`*\n\n` +
      `✿ Info : Masukkan teks atau reply media yang ingin diupload\n` +
      `✿ Penggunaan : ${usedPrefix + command} <teks / reply media>\n` +
      `✿ Contoh Teks : ${usedPrefix + command} Halo semua!\n` +
      `✿ Contoh Media : Balas foto/video/vn/stiker/stiker audio dengan ${usedPrefix + command} [caption]\n` +
      `✿ Saluran Langsung : ${usedPrefix + command} <id_channel> | <pesan>\n` +
      `✿ List Saluran : ${usedPrefix}listch`
    )
  }

  let type = 'text'
  let buffer = null
  let audioBuffer = null
  let isAnimated = false
  let audioSeconds = 0
  let waveform = null

  if (isAudioSticker) {
    type = 'audiosticker'
    if (cachedAudioSticker) {
      buffer = cachedAudioSticker.stickerBuffer
      audioBuffer = cachedAudioSticker.audioBuffer
      isAnimated = cachedAudioSticker.isAnimated
      audioSeconds = cachedAudioSticker.audioSeconds
      waveform = cachedAudioSticker.waveform
    } else {
      buffer = await downloadFromNode(audioStickerObj, 'sticker').catch(async () =>
        quoted.download ? await quoted.download() : null
      )
      audioBuffer = await downloadFromNode(embeddedAudioObj, 'audio')
      isAnimated = Boolean(audioStickerObj.isAnimated)
      audioSeconds = Number(embeddedAudioObj.seconds || 0)
      waveform = embeddedAudioObj.waveform || null
    }
  } else if (isSticker || isImage || isVideo || isAudio) {
    if (quoted.download) {
      buffer = await quoted.download()
    } else if (quoted.msg) {
      const msgType = quoted.mtype?.replace('Message', '') || (isSticker ? 'sticker' : mime.split('/')[0])
      buffer = await downloadFromNode(quoted.msg, msgType)
    }

    if (isSticker) type = 'sticker'
    else if (isImage) type = 'image'
    else if (isVideo && /^(audiosticker|stikeraudio|stickeraudio)$/i.test(caption)) {
      const converted = await videoToAudioStickerData(buffer)
      type = 'audiosticker'
      buffer = converted.stickerBuffer
      audioBuffer = converted.audioBuffer
      isAnimated = converted.isAnimated
      audioSeconds = converted.audioSeconds
      waveform = converted.waveform
      caption = ''
    } else if (isVideo) type = 'video'
    else if (isAudio) type = 'audio'
  }

  const draft = {
    type,
    buffer,
    audioBuffer,
    isAnimated,
    audioSeconds,
    waveform,
    caption,
    mime,
    sender: m.sender,
    createdAt: Date.now()
  }

  if (directTarget) {
    await m.react('🕒')
    try {
      await sendToChannel(conn, directTarget, draft)
      await m.react('✅')
      return m.reply(
        `*\`Upload Channel WhatsApp\`*\n\n` +
        `✿ Status : Berhasil diunggah\n` +
        `✿ Saluran : ${directTarget}\n` +
        `✿ Tipe : ${TYPE_LABELS[type] || type}`
      )
    } catch (e) {
      await m.react('❌')
      return m.reply(
        `*\`Upload Channel WhatsApp\`*\n\n` +
        `✿ Status : Gagal\n` +
        `✿ Error : ${e.message}`
      )
    }
  }

  await m.react('🕒')
  const channels = await getAdminChannels(conn)

  if (!channels.length) {
    await m.react('❌')
    return m.reply(
      `*\`Upload Channel WhatsApp\`*\n\n` +
      `✿ Status : Gagal\n` +
      `✿ Info : Bot belum terdaftar sebagai Admin atau Owner di saluran manapun.`
    )
  }

  const draftId = Math.random().toString(36).substring(2, 9)
  global.upchDrafts.set(draftId, draft)

  const previewCaption = caption ? (caption.length > 50 ? caption.slice(0, 50) + '...' : caption) : 'Tanpa caption'

  const bodyText =
    `*\`Upload Channel WhatsApp\`*\n\n` +
    `✿ Tipe : ${TYPE_LABELS[type] || type}\n` +
    `✿ Konten : ${previewCaption}\n` +
    `✿ Total Saluran : ${channels.length} Saluran\n` +
    `✿ Hak Akses : Admin & Owner\n\n` +
    `Silakan pilih saluran target melalui tombol di bawah:`

  const button = new Button(conn)
    .setTitle('WhatsApp Channel Post')
    .setBody(bodyText)
    .setFooter(global.wm || 'ʀyᴏ yᴀᴍᴀᴅᴀ - ᴍᴅ')

  button.addSelection('📋 Pilih Channel')
  button.makeSection('Saluran Admin & Owner')

  for (let i = 0; i < Math.min(channels.length, 50); i++) {
    const ch = channels[i]
    const shortName = ch.name.slice(0, 24)
    button.makeRow(
      `Role: ${ch.role}`,
      `${i + 1}. ${shortName}`,
      `ID: ${ch.id}`,
      `${usedPrefix}upch_send ${draftId} ${ch.id}`
    )
  }

  button.addReply('❌ Batalkan', `${usedPrefix}upch_send cancel ${draftId}`)

  await button.send(m.chat, { quoted: m })
  await m.react('✅')
}

handler.before = async function (m) {
  if (!m?.id || !m?.message) return
  const asmSticker = m.message?.audioStickerMessage?.message?.stickerMessage
  const plainSticker = m.message?.stickerMessage
  const stickerObj = asmSticker || plainSticker
  const audioObj = stickerObj?.audioMessage || m.message?.audioStickerMessage?.message?.audioMessage
  if (!stickerObj || !audioObj) return
  if (globalThis.__audioStickerCache?.has(m.id)) return

  try {
    const [stickerBuffer, audioBuffer] = await Promise.all([
      downloadFromNode(stickerObj, 'sticker'),
      downloadFromNode(audioObj, 'audio')
    ])
    saveAudioStickerCache(m.id, {
      stickerBuffer,
      audioBuffer,
      isAnimated: Boolean(stickerObj.isAnimated),
      audioSeconds: Number(audioObj.seconds || 5),
      waveform: audioObj.waveform || null
    })
  } catch {}
}

handler.help = ['upch <caption>', 'listch']
handler.tags = ['owner']
handler.command = /^(upch|listch|upch_send|listch_detail)$/i
handler.owner = true

export default handler