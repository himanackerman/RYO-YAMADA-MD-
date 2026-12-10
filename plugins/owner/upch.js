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
import { QueryIds, XWAPaths } from 'baileys/lib/Types/index.js'
import { getBinaryNodeChild, S_WHATSAPP_NET } from 'baileys/lib/WABinary/index.js'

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

async function fetchChannelMetaRaw(conn, jid) {
  const resultNode = await conn.query({
    tag: 'iq',
    attrs: {
      id: conn.generateMessageTag(),
      type: 'get',
      to: S_WHATSAPP_NET,
      xmlns: 'w:mex'
    },
    content: [
      {
        tag: 'query',
        attrs: { query_id: QueryIds.METADATA },
        content: Buffer.from(
          JSON.stringify({
            variables: {
              fetch_creation_time: false,
              fetch_full_image: false,
              fetch_viewer_metadata: true,
              input: { key: jid, type: 'JID' }
            }
          }),
          'utf-8'
        )
      }
    ]
  })

  const child = getBinaryNodeChild(resultNode, 'result')
  if (!child?.content) return null

  const buf = Buffer.isBuffer(child.content)
    ? child.content
    : Buffer.from(String(child.content), 'utf-8')
  const rawText = buf.toString('utf-8')

  try {
    const json = JSON.parse(rawText)
    const meta = json?.data?.[XWAPaths.xwa2_newsletter_metadata] || json?.data?.xwa2_newsletter || json?.data?.result
    if (meta) {
      return {
        id: meta.id || jid,
        name: meta.thread_metadata?.name?.text || meta.name || 'Saluran WhatsApp',
        role: (meta.viewer_metadata?.role || meta.thread_metadata?.viewer_metadata?.role || '').toUpperCase(),
        subscribers: meta.thread_metadata?.subscribers_count || 0
      }
    }
  } catch {}

  const vMatch = rawText.match(/(?:VERIFIED|UNVERIFIED)/)
  const roleSearchArea = vMatch ? rawText.slice(vMatch.index) : rawText.slice(-200)
  const roleMatches = [...roleSearchArea.matchAll(/(OWNER|ADMIN|SUBSCRIBER|GUEST)/g)]
  const role = roleMatches.length ? roleMatches[roleMatches.length - 1][1] : ''

  let name = ''
  const stateIdx = buf.indexOf('ACTIVE') !== -1 ? buf.indexOf('ACTIVE') + 6 : (buf.indexOf('SUSPENDED') !== -1 ? buf.indexOf('SUSPENDED') + 9 : -1)
  if (stateIdx !== -1 && stateIdx + 2 < buf.length) {
    for (const offset of [1, 2]) {
      if (stateIdx + offset >= buf.length) break
      const [strLen, strStart] = readVarint(buf, stateIdx + offset)
      if (strLen > 1 && strLen < 200 && strStart + strLen <= buf.length) {
        const tail = buf.subarray(strStart + strLen, strStart + strLen + 16).toString('utf-8')
        const nextByte = buf[strStart + strLen]
        if (nextByte === undefined || nextByte < 0x20 || /^1[5-9]\d{14}/.test(tail) || /^\/m\d+\/v\//.test(tail)) {
          const candidate = buf.subarray(strStart, strStart + strLen).toString('utf-8').trim()
          if (candidate && !candidate.includes('@newsletter') && !/^https?:\/\//i.test(candidate)) {
            name = candidate
            break
          }
        }
      }
    }
  }

  if (!name) {
    const afterState = stateIdx !== -1 ? buf.subarray(stateIdx).toString('utf-8') : rawText
    const m = afterState.match(/([^\x00-\x1F]{2,80}?)(?=1[5-9]\d{14}|\/m\d+\/v\/|[\x00-\x1F]|$)/)
    if (m?.[1]) {
      const cleaned = m[1].trim()
      if (cleaned && !cleaned.includes('@newsletter') && !/^https?:\/\//i.test(cleaned)) {
        name = cleaned
      }
    }
  }

  return {
    id: jid,
    name: name || `Saluran (${jid.split('@')[0]})`,
    role,
    subscribers: '-'
  }
}

async function getAdminChannels(conn) {
  const adminChannels = []
  const seen = new Set()
  const discoveredJids = new Set()

  const addChannel = (id, name, role = 'ADMIN', subscribers = 0) => {
    if (!id || seen.has(id)) return
    seen.add(id)
    adminChannels.push({ id, name, role, subscribers })
  }

  try {
    const resultNode = await conn.query({
      tag: 'iq',
      attrs: {
        id: conn.generateMessageTag(),
        type: 'get',
        to: S_WHATSAPP_NET,
        xmlns: 'w:mex'
      },
      content: [
        {
          tag: 'query',
          attrs: { query_id: '6388546374527196' },
          content: Buffer.from(JSON.stringify({ variables: {} }), 'utf-8')
        }
      ]
    })

    const child = getBinaryNodeChild(resultNode, 'result')
    if (child?.content) {
      const rawText = Buffer.isBuffer(child.content)
        ? child.content.toString('utf-8')
        : String(child.content)

      let parsedJson = null
      try {
        parsedJson = JSON.parse(rawText)
      } catch {}

      if (parsedJson) {
        const result = parsedJson?.data?.xwa2_newsletter_subscribed ?? parsedJson?.data
        const list = Array.isArray(result) ? result : (result?.newsletters || [])

        for (const ch of list) {
          const role = (
            ch?.viewer_metadata?.role ||
            ch?.role ||
            ch?.thread_metadata?.viewer_metadata?.role ||
            ''
          ).toUpperCase()

          if (role === 'ADMIN' || role === 'OWNER') {
            const id = ch.id || ch.jid
            const name = ch.thread_metadata?.name?.text || ch.name || 'Saluran WhatsApp'
            const subscribers = ch.thread_metadata?.subscribers_count || ch.subscribers || 0
            addChannel(id, name, role, subscribers)
          }
        }
      } else {
        for (const m of rawText.matchAll(/120363\d{10,}@newsletter/g)) {
          discoveredJids.add(m[0])
        }
      }
    }
  } catch (err) {
    console.error('[upch getAdminChannels wmex error]:', err.message)
  }

  for (const j of Object.keys(conn.chats || {})) {
    if (j.endsWith('@newsletter')) discoveredJids.add(j)
  }
  for (const j of Object.keys(global.db?.data?.chats || {})) {
    if (j.endsWith('@newsletter')) discoveredJids.add(j)
  }
  if (Array.isArray(global.chList)) {
    for (const j of global.chList) {
      if (typeof j === 'string' && j.endsWith('@newsletter')) discoveredJids.add(j)
    }
  }

  const toCheck = [...discoveredJids].filter(j => !seen.has(j))
  if (toCheck.length) {
    const metas = await Promise.all(
      toCheck.map(jid => fetchChannelMetaRaw(conn, jid).catch(() => null))
    )
    for (const meta of metas) {
      if (!meta) continue
      if (meta.role === 'ADMIN' || meta.role === 'OWNER') {
        const name = meta.id === global.chId && global.newsletterName
          ? global.newsletterName
          : meta.name
        addChannel(meta.id, name, meta.role, meta.subscribers)
      }
    }
  }

  if (!adminChannels.length && Array.isArray(global.chList) && global.chList.length) {
    for (const jid of global.chList) {
      if (typeof jid === 'string' && jid.endsWith('@newsletter')) {
        addChannel(jid, `Saluran (${jid.split('@')[0]})`, 'OWNER/ADMIN', '-')
      }
    }
  }

  return adminChannels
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

  if ((command === 'upch' || command === 'listch') && /^debug$/i.test((text || '').trim())) {
    const dbg = []
    try {
      const resultNode = await conn.query({
        tag: 'iq',
        attrs: { id: conn.generateMessageTag(), type: 'get', to: S_WHATSAPP_NET, xmlns: 'w:mex' },
        content: [{ tag: 'query', attrs: { query_id: '6388546374527196' }, content: Buffer.from(JSON.stringify({ variables: {} }), 'utf-8') }]
      })
      const child = getBinaryNodeChild(resultNode, 'result')
      const raw = child?.content
        ? (Buffer.isBuffer(child.content) ? child.content.toString('utf-8') : String(child.content))
        : ''
      dbg.push(`node: ${resultNode?.tag} attrs=${JSON.stringify(resultNode?.attrs || {})}`)
      dbg.push(`child: ${child?.tag || 'none'} len=${raw.length}`)
      dbg.push(`raw[0..250]: ${raw.slice(0, 250).replace(/[^\x20-\x7E]/g, '.')}`)
      const ids = [...new Set([...raw.matchAll(/120363\d{10,}(?:@newsletter)?/g)].map(x => x[0]))]
      dbg.push(`ids in raw (${ids.length}): ${ids.join(', ') || '-'}`)
      if (ids[0]) {
        const mNode = await conn.query({
          tag: 'iq',
          attrs: { id: conn.generateMessageTag(), type: 'get', to: S_WHATSAPP_NET, xmlns: 'w:mex' },
          content: [{
            tag: 'query',
            attrs: { query_id: QueryIds.METADATA },
            content: Buffer.from(JSON.stringify({ variables: { fetch_creation_time: false, fetch_full_image: false, fetch_viewer_metadata: true, input: { key: ids[0], type: 'JID' } } }), 'utf-8')
          }]
        })
        const mChild = getBinaryNodeChild(mNode, 'result')
        const mRaw = mChild?.content ? (Buffer.isBuffer(mChild.content) ? mChild.content.toString('utf-8') : String(mChild.content)) : ''
        dbg.push(`meta[0] len=${mRaw.length} tail: ${mRaw.slice(-450).replace(/[^\x20-\x7E]/g, '.')}`)
        const parsed0 = await fetchChannelMetaRaw(conn, ids[0]).catch(() => null)
        dbg.push(`parsed[0]: ${JSON.stringify(parsed0)}`)
      }
    } catch (e) {
      dbg.push(`wmex err: ${e.message}`)
    }
    const cChats = Object.keys(conn.chats || {}).filter(j => j.endsWith('@newsletter'))
    const dChats = Object.keys(global.db?.data?.chats || {}).filter(j => j.endsWith('@newsletter'))
    dbg.push(`conn.chats (${cChats.length}): ${cChats.join(', ') || '-'}`)
    dbg.push(`db.chats (${dChats.length}): ${dChats.join(', ') || '-'}`)
    return m.reply(dbg.join('\n'))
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