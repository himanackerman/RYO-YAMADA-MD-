import fs from 'fs'
import os from 'os'
import path from 'path'
import crypto from 'crypto'
import pb from 'protobufjs/minimal.js'
import * as baileys from 'baileys'

const Writer = pb.Writer || pb.default?.Writer

const COLOR_PRESETS = {
  // Warna dasar & bawaan awal
  pink: 'ff69b4',
  biru: '1e90ff',
  ungu: '9b59b6',
  hitam: '121212',
  hijau: '2ecc71',
  merah: 'e74c3c',
  kuning: 'f1c40f',
  oren: 'e67e22',
  putih: 'f5f6fa',

  // Variasi merah, marun & burgundy
  merah_muda: 'ffb6c1',
  merah_tua: '8b0000',
  marun: '800000',
  merah_delima: 'e0115f',
  merah_bata: 'b22222',
  merah_hati: '7b1113',
  merah_jambu: 'ff4d6d',
  merah_darah: '660000',
  merah_ceri: 'de3163',
  merah_stroberi: 'fc5a8d',
  merah_semangka: 'fc6c85',
  merah_anggur: '722f37',
  merah_manggis: '5d2e46',
  kirmizi: 'dc143c',
  koral: 'ff7f50',
  koral_muda: 'ff9e80',
  koral_tua: 'ff5252',
  salmon: 'fa8072',
  salmon_muda: 'ffa07a',
  salmon_gelap: 'e9967a',
  terakota: 'e2725b',
  burgundy: '800020',
  wine: '722f37',
  vermilion: 'e34234',
  scarlet: 'ff2400',
  ruby: 'e0115f',
  garnet: '733635',

  // Variasi pink, mawar & magenta
  pink_muda: 'ffc0cb',
  pink_tua: 'c71585',
  pink_bayi: 'f4c2c2',
  pink_permen: 'ff85a2',
  pink_pastel: 'ffd1dc',
  pink_neon: 'ff6ec7',
  pink_debu: 'd8a7b1',
  pink_flamingo: 'fc8eac',
  magenta: 'ff00ff',
  fusia: 'ff1493',
  rose: 'ff007f',
  mawar: 'ff007f',
  mawar_debu: 'c08081',
  mawar_tua: '9e475a',
  rose_gold: 'b76e79',
  peach: 'ffdab9',
  persik: 'ffbe98',
  persik_lembut: 'f8c8b8',
  blush: 'de5d83',
  orchid_pink: 'f2bdcd',
  hot_pink: 'ff69b4',

  // Variasi oren, jingga & cokelat
  oren_muda: 'ffa07a',
  oren_tua: 'd35400',
  jingga: 'ff7518',
  jingga_terang: 'ff8c00',
  jingga_senja: 'fd5e53',
  jingga_bakar: 'cc5500',
  amber: 'ffbf00',
  aprikot: 'fbceb1',
  mandarin: 'f37a48',
  tangerine: 'f28500',
  persimmon: 'ec5800',
  cokelat: '8b4513',
  cokelat_muda: 'd2691e',
  cokelat_tua: '3e2723',
  cokelat_susu: 'a0522d',
  cokelat_gelap: '4a2c18',
  cokelat_kayu: '795548',
  cokelat_karamel: 'af6e4d',
  kopi: '6f4e37',
  kopi_susu: 'a67b5b',
  espresso: '3c280d',
  cappuccino: '8b5a2b',
  moka: '967969',
  karamel: 'c68e17',
  kayu_manis: 'd2691e',
  tan: 'd2b48c',
  krem: 'fffdd0',
  krem_hangat: 'f3ead8',
  gading: 'fffff0',
  beige: 'f5f5dc',
  khaki: 'c3b091',
  sienna: 'a0522d',
  umber: '635147',
  chestnut: '954535',
  hazelnut: '9e765a',
  walnut: '773f1a',
  mahoni: 'c04000',
  kayu_jati: '855e42',

  // Variasi kuning, emas & krem hangat
  kuning_muda: 'fffacd',
  kuning_tua: 'b7950b',
  kuning_cerah: 'ffea00',
  kuning_kenari: 'ffef00',
  kuning_mentega: 'f8de7e',
  kuning_pasir: 'f4c430',
  emas: 'ffd700',
  emas_tua: 'd4af37',
  emas_muda: 'f9e076',
  emas_antiknya: 'cfb53b',
  mustard: 'ffdb58',
  lemon: 'fff44f',
  lemon_limau: 'fde910',
  kunyit: 'e1ad01',
  sampanye: 'f7e7ce',
  flaks: 'eedc82',
  gandum: 'f5deb3',
  safron: 'f4c430',
  ochre: 'cc7722',

  // Variasi hijau, zamrud, sage & toska
  hijau_muda: '90ee90',
  hijau_tua: '006400',
  hijau_daun: '228b22',
  hijau_limau: '32cd32',
  hijau_apel: '8db600',
  hijau_botol: '006a4e',
  hijau_giok: '00a86b',
  hijau_melon: 'a8e4a0',
  hijau_pupus: 'b2d3c2',
  hijau_akasia: '789b73',
  hijau_hutan: '228b22',
  hijau_zamrud: '50c878',
  hijau_mint: '3eb489',
  hijau_sage: '9dc183',
  hijau_zaitun: '808000',
  hijau_lumut: '4a5d23',
  hijau_pinus: '01796f',
  hijau_teh: 'd0f0c0',
  hijau_matcha: '93a87e',
  hijau_alpukat: '568203',
  hijau_pisang: '8a9a5b',
  hijau_selada: '7bb661',
  lime: 'a3e635',
  mint: '98ff98',
  toska: '40e0d0',
  toska_tua: '008b8b',
  toska_muda: 'afeeee',
  turquoise: '30d5c8',
  zamrud: '50c878',
  emerald: '50c878',
  jade: '00a86b',
  zaitun: '808000',
  olive: '6b8e23',
  olive_drab: '6b8e23',
  sage: '9dc183',
  teal: '008080',
  teal_muda: '5f9ea0',
  teal_gelap: '004d40',
  aquamarine: '7fffd4',
  pistachio: '93c572',
  lumut: '4a5d23',
  pinus: '01796f',
  chartreuse: '7fff00',
  seafoam: '93e9be',
  celadon: 'ace1af',
  hunter_green: '355e3b',

  // Variasi biru, sian, safir & indigo
  biru_muda: '87cefa',
  biru_tua: '00008b',
  biru_langit: '87ceeb',
  biru_laut: '006994',
  biru_dongker: '000080',
  biru_elektrik: '7df9ff',
  biru_bayi: '89cff0',
  biru_berlian: 'b9f2ff',
  biru_samudra: '0077be',
  biru_angin: 'b0e0e6',
  biru_pantai: '40b5ad',
  biru_kabut: '6c8ebf',
  biru_senja: '4682b4',
  biru_malam: '191970',
  biru_es: 'e0f7fa',
  biru_pastel: 'aec6cf',
  navy: '1b263b',
  nila: '4b0082',
  indigo: '4b0082',
  sian: '00ffff',
  aqua: '00bcd4',
  kobalt: '0047ab',
  safir: '0f52ba',
  sapphire: '0f52ba',
  denim: '1560bd',
  cerulean: '007ba7',
  periwinkle: 'ccccff',
  steel_blue: '4682b4',
  cadet_blue: '5f9ea0',
  cornflower: '6495ed',
  prussian_blue: '003153',
  aegean: '1f456e',

  // Variasi ungu, lavender & violet
  ungu_muda: 'dda0dd',
  ungu_tua: '4b0082',
  ungu_terong: '614051',
  ungu_anggur: '6f2da8',
  ungu_pastel: 'cb99c9',
  ungu_lembut: 'c3b1e1',
  ungu_gelap: '301934',
  ungu_kuning: '9370db',
  lavender: 'e6e6fa',
  lavender_tua: '967bb6',
  lilac: 'c8a2c8',
  terong: '614051',
  plum: '8e4585',
  amethyst: '9966cc',
  orchid: 'da70d6',
  violet: '8f00ff',
  mauve: 'e0b0ff',
  heliotrope: 'df73ff',
  wisteria: 'c9a0dc',
  mulberry: 'c54b8c',
  byzantium: '702963',

  // Variasi abu-abu, metalik, hitam & putih
  abu_abu: '808080',
  abu_muda: 'd3d3d3',
  abu_tua: '4a4a4a',
  abu_perak: 'a9a9a9',
  abu_asap: '848482',
  abu_batu: '778899',
  abu_kabut: 'b0c4de',
  arang: '36454f',
  charcoal: '36454f',
  perak: 'c0c0c0',
  silver: 'bdc3c7',
  slate: '708090',
  gunmetal: '2c3539',
  putih_bersih: 'ffffff',
  putih_tulang: 'f8f9fa',
  putih_susu: 'fdfdfd',
  putih_mutiara: 'eae0c8',
  putih_salju: 'fffafa',
  putih_awan: 'f0f8ff',
  hitam_pekat: '000000',
  hitam_karbon: '1c1c1c',
  hitam_arang: '1b1b1b',
  hitam_matte: '28282b',
  onyx: '353839',
  obsidian: '1c1b1d',

  // Warna pastel, estetik & metalik tambahan
  pastel_pink: 'ffd1dc',
  pastel_biru: 'aec6cf',
  pastel_ungu: 'cb99c9',
  pastel_hijau: '77dd77',
  pastel_kuning: 'fdfd96',
  pastel_oren: 'ffb347',
  pastel_peach: 'ffdab9',
  pastel_mint: 'b5ead7',
  pastel_lavender: 'dcd0ff',
  pastel_krem: 'fff5e4',
  perunggu: 'cd7f32',
  bronze: 'cd7f32',
  tembaga: 'b87333',
  copper: 'b87333',
  karat: 'b7410e',
  rust: 'b7410e',
  titanium: '878681',
  pewter: '899499',
  brass: 'b5a642',
  kuningan: 'b5a642'
}

const WA_NATIVE_THEMES = new Set([
  'default', 'whatsapp-green', 'pearl-indigo', 'tyrian-purple', 'sunset-orange',
  'merino-teal', 'royal-blue', 'dark-cerulean', 'charcoal-green', 'persian-plum',
  'dune-mono', 'default-blue', 'default-mono', 'sky-blue', 'brown', 'cream',
  'emerald', 'lemon', 'lime', 'pink', 'red', 'sunrise-orange', 'warm-yellow',
  'whatsapp-green-tonal', 'pearl-indigo-tonal', 'pearl-indigo-minimal',
  'tyrian-purple-tonal', 'sunset-orange-tonal', 'merino-teal-tonal',
  'royal-blue-tonal', 'dark-cerulean-tonal', 'charcoal-green-tonal',
  'persian-plum-tonal', 'dune-mono-tonal', 'default-blue-tonal',
  'default-blue-minimal', 'default-mono-tonal', 'default-mono-minimal',
  'sky-blue-tonal', 'sky-blue-minimal', 'brown-tonal', 'cream-tonal',
  'emerald-tonal', 'lemon-tonal', 'lime-tonal', 'pink-tonal', 'red-tonal',
  'sunrise-orange-tonal', 'warm-yellow-tonal'
])

const normId = (jid) => String(jid || '').split('@')[0].split(':')[0]

const WRAPPERS = [
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'ephemeralMessage',
  'documentWithCaptionMessage',
  'editedMessage'
]

const findImageMedia = (obj, depth = 0, hint = '') => {
  if (!obj || typeof obj !== 'object' || depth > 7) return null

  if (obj.imageMessage) return findImageMedia(obj.imageMessage, depth + 1, 'image')
  if (obj.documentMessage && /^image\//i.test(obj.documentMessage.mimetype || '')) {
    return findImageMedia(obj.documentMessage, depth + 1, 'document')
  }
  for (const key of WRAPPERS) {
    if (obj[key]?.message) {
      return findImageMedia(obj[key].message, depth + 1, key === 'documentWithCaptionMessage' ? 'document' : hint)
    }
  }

  if (obj.msg && typeof obj.msg === 'object') {
    const mtype = String(obj.mtype || '')
    const next = /image/i.test(mtype) ? 'image' : /document/i.test(mtype) ? 'document' : hint
    const found = findImageMedia(obj.msg, depth + 1, next)
    if (found) return found
  }
  for (const inner of [obj.message, obj.fakeObj?.message]) {
    if (inner && typeof inner === 'object') {
      const found = findImageMedia(inner, depth + 1, hint)
      if (found) return found
    }
  }

  if (obj.mediaKey && (obj.directPath || obj.url)) {
    const mime = String(obj.mimetype || '')
    if (hint === 'image' || /^image\//i.test(mime)) {
      const dlType = hint || (/^image\/(jpeg|jpg|png|webp)$/i.test(mime) ? 'image' : 'document')
      return {
        media: obj,
        dlType
      }
    }
  }

  return null
}

const extractMediaTarget = (m) => {
  const quoted = m.quoted && findImageMedia(m.quoted)
  if (quoted) return {
    holder: m.quoted,
    ...quoted
  }
  const self = findImageMedia(m)
  return self ? {
    holder: m,
    ...self
  } : null
}

const getMediaBuffer = async ({
  holder,
  media,
  dlType
}) => {
  if (typeof holder?.download === 'function') {
    try {
      const buf = await holder.download()
      if (Buffer.isBuffer(buf) && buf.length) return buf
    } catch {}
  }
  const stream = await baileys.downloadContentFromMessage(media, dlType)
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

const fetchUrlBuffer = async (url) => {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(20000)
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  if (!/^image\//i.test(res.headers.get('content-type') || '')) throw new Error('URL bukan file gambar')
  return Buffer.from(await res.arrayBuffer())
}

const encryptWallpaper = (imgBuf) => {
  const mediaKey = crypto.randomBytes(32)
  const keys = Buffer.from(
    crypto.hkdfSync('sha256', mediaKey, Buffer.alloc(32), Buffer.from('WhatsApp Chat Wallpaper Keys'), 112)
  )
  const iv = keys.subarray(0, 16)
  const cipherKey = keys.subarray(16, 48)
  const macKey = keys.subarray(48, 80)

  const cipher = crypto.createCipheriv('aes-256-cbc', cipherKey, iv)
  const enc = Buffer.concat([cipher.update(imgBuf), cipher.final()])
  const mac = crypto.createHmac('sha256', macKey).update(Buffer.concat([iv, enc])).digest().subarray(0, 10)
  const encFile = Buffer.concat([enc, mac])

  return {
    encFile,
    mediaKey,
    fileSha256: crypto.createHash('sha256').update(imgBuf).digest(),
    fileEncSha256: crypto.createHash('sha256').update(encFile).digest()
  }
}

const uploadDirect = async (conn, encFile, fileEncSha256) => {
  const mediaConn =
    (await conn.refreshMediaConn?.(false).catch(() => null)) ||
    (await conn.refreshMediaConn?.(true).catch(() => null))
  const auth = mediaConn?.auth
  const hosts = mediaConn?.hosts?.length ? mediaConn.hosts : [{
    hostname: 'mmg.whatsapp.net'
  }]
  if (!auth) return null
  const token = fileEncSha256.toString('base64url')

  for (const h of hosts) {
    const host = h.hostname || h
    const url = `https://${host}/mms/chat-wallpaper-image/${encodeURIComponent(token)}?auth=${encodeURIComponent(auth)}&token=${encodeURIComponent(token)}`
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          Origin: 'https://web.whatsapp.com'
        },
        body: encFile
      })
      if (!res.ok) continue
      const json = await res.json().catch(() => null)
      const directPath = json?.direct_path || json?.directPath
      if (directPath) return directPath
    } catch {}
  }

  return null
}

const uploadViaBaileys = async (conn, encFile, fileEncSha256) => {
  const tmpFile = path.join(os.tmpdir(), `wp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.enc`)
  try {
    fs.writeFileSync(tmpFile, encFile)
    const up = await conn.waUploadToServer(tmpFile, {
      fileEncSha256B64: fileEncSha256.toString('base64'),
      mediaType: 'image'
    })
    return up?.directPath || null
  } finally {
    fs.rmSync(tmpFile, {
      force: true
    })
  }
}

const uploadWallpaper = async (conn, imgBuf) => {
  const {
    encFile,
    mediaKey,
    fileSha256,
    fileEncSha256
  } = encryptWallpaper(imgBuf)

  const directPath =
    (await uploadDirect(conn, encFile, fileEncSha256)) || (await uploadViaBaileys(conn, encFile, fileEncSha256))
  if (!directPath) throw new Error('Server CDN tidak mengembalikan directPath')

  return {
    directPath,
    mediaKey,
    fileEncSha256,
    fileSha256
  }
}

const encodeChatTheme = (theme) => {
  const w = Writer.create().uint32(8).int64(theme.settingTimestampMs)

  if (theme.clearTheme) {
    w.uint32(16).bool(true)
  } else if (theme.solidColor) {
    const {
      backgroundLightArgb,
      backgroundDarkArgb,
      isDoodleEnabled = true
    } = theme.solidColor
    w.uint32(90)
      .fork()
      .uint32(13)
      .fixed32(backgroundLightArgb)
      .uint32(21)
      .fixed32(backgroundDarkArgb)
      .uint32(24)
      .bool(isDoodleEnabled)
      .ldelim()
  } else if (theme.customImage) {
    const {
      directPath,
      mediaKey,
      fileEncSha256,
      fileSha256,
      dimLevel = 0
    } = theme.customImage
    w.uint32(106)
      .fork()
      .uint32(10)
      .string(directPath)
      .uint32(18)
      .bytes(mediaKey)
      .uint32(26)
      .bytes(fileEncSha256)
      .uint32(34)
      .bytes(fileSha256)
      .uint32(45)
      .float(dimLevel)
      .ldelim()
  }

  return w.finish()
}

let handler = async (m, {
  conn,
  text,
  usedPrefix,
  command,
  isOwner,
  isROwner
}) => {
  const reply = (t) =>
    typeof m.reply === 'function' ? m.reply(t) : conn.sendMessage(m.chat, {
      text: t
    }, {
      quoted: m
    })
  const react = (emoji) => conn.sendMessage(m.chat, {
    react: {
      text: emoji,
      key: m.key
    }
  }).catch(() => {})

  if (!m.chat.endsWith('@g.us')) {
    return reply('❌ Perintah ini hanya bisa digunakan di dalam grup yaa~')
  }

  const meta = await conn.groupMetadata(m.chat).catch(() => null)
  if (!meta) return reply('❌ Gagal mengambil metadata grup~')

  const me = conn.authState?.creds?.me || conn.user || {}
  const senderIds = new Set([m.sender, m.key?.participant].map(normId).filter(Boolean))
  const botIds = new Set([me.id, me.lid].map(normId).filter(Boolean))

  const isAdminOf = (ids) =>
    meta.participants?.some(
      (p) =>
      (p.admin === 'admin' || p.admin === 'superadmin') && [p.id, p.lid, p.phoneNumber].map(normId).some((x) => x && ids.has(x))
    )
  const isSenderAdmin = isAdminOf(senderIds)
  const isBotAdmin = isAdminOf(botIds)

  if (!isSenderAdmin && !isOwner && !isROwner) {
    return reply('❌ Khusus Admin Grup atau Owner yang bisa mengganti tema grup yaa~')
  }

  if (meta.restrict && !isBotAdmin) {
    return reply('❌ Jadikan bot sebagai Admin Grup dulu supaya bisa mengubah tema grup~')
  }

  const q = (text || '').trim()
  const mediaTarget = extractMediaTarget(m)
  const urlMatch = q.match(/^(https?:\/\/\S+)$/i)

  if (!q && !mediaTarget) {
    const colorKeys = Object.keys(COLOR_PRESETS)
    const colorList = colorKeys.map((k) => `• \`${k}\``).join('\n')

    return reply(
      `🎨 *GANTI TEMA & WALLPAPER GRUP*\n\n` +
      `• *Warna Hex:* ${usedPrefix}${command} #ff69b4\n` +
      `• *Warna Cepat:* ${usedPrefix}${command} emerald\n` +
      `• *Preset WA:* ${usedPrefix}${command} royal-blue\n` +
      `• *Wallpaper Foto:* Reply/kirim foto, dokumen gambar, atau link foto + ${usedPrefix}${command}\n` +
      `• *Reset Bawaan:* ${usedPrefix}${command} reset\n\n` +
      `🎨 *LIST WARNA (${colorKeys.length}):*\n` +
      `${colorList}`
    )
  }

  const qLower = q.toLowerCase().replace(/\s+/g, '_')
  const isReset = /^(reset|hapus|clear|limpar)$/i.test(q)
  const presetHex = COLOR_PRESETS[qLower]
  const hexInput = presetHex || (/^#?[0-9a-f]{6}$/i.test(q) ? q.replace('#', '') : null)
  const waPreset = !mediaTarget && !urlMatch && WA_NATIVE_THEMES.has(q.toLowerCase()) ? q.toLowerCase() : null

  if (!isReset && !hexInput && !waPreset && !mediaTarget && !urlMatch) {
    return reply(
      `Format tidak dikenali~ Gunakan kode hex (\`#ff69b4\`), nama warna (\`emerald\`), preset WA (\`royal-blue\`), reply foto/dokumen gambar, atau ketik \`${usedPrefix}${command} reset\``
    )
  }

  await react('⏳')

  try {
    if (waPreset && typeof conn.setThemeGroup === 'function') {
      await conn.setThemeGroup(m.chat, {
        theme: waPreset
      })
      await react('✅')
      return
    }

    const theme = {
      settingTimestampMs: Date.now()
    }

    if (isReset) {
      theme.clearTheme = true
    } else if (hexInput) {
      const cor = (0xff000000 | parseInt(hexInput, 16)) >>> 0
      theme.solidColor = {
        backgroundLightArgb: cor,
        backgroundDarkArgb: cor,
        isDoodleEnabled: true
      }
    } else {
      const imgBuf = mediaTarget ? await getMediaBuffer(mediaTarget) : await fetchUrlBuffer(urlMatch[1])
      if (!Buffer.isBuffer(imgBuf) || !imgBuf.length) {
        throw new Error('Buffer gambar kosong atau gagal diunduh')
      }

      const up = await uploadWallpaper(conn, imgBuf)
      theme.customImage = {
        ...up,
        dimLevel: 0
      }
    }

    const msg = Writer.create()
      .uint32(98)
      .fork()
      .uint32(16)
      .int32(34)
      .uint32(242)
      .bytes(encodeChatTheme(theme))
      .ldelim()
      .finish()

    const modo = meta.addressingMode || (me.lid ? 'lid' : 'pn')
    const meId = modo === 'lid' && me.lid ? me.lid : me.id
    const {
      ciphertext
    } = await conn.signalRepository.encryptGroupMessage({
      group: m.chat,
      data: baileys.writeRandomPadMax16(msg),
      meId
    })

    await conn.sendNode({
      tag: 'message',
      attrs: {
        id: baileys.generateMessageIDV2(me.id),
        to: m.chat,
        type: 'media',
        addressing_mode: modo
      },
      content: [{
        tag: 'enc',
        attrs: {
          v: '2',
          type: 'skmsg',
          mediatype: 'chat_theme'
        },
        content: ciphertext
      }]
    })

    await react('✅')
  } catch (err) {
    await react('❌')
    return reply(`❌ Gagal mengubah tema grup:\n${err.message}`)
  }
}

handler.help = ['tema <warna/reset>']
handler.tags = ['group']
handler.command = /^(tema|settema|theme|temagc)$/i
handler.group = true

export default handler