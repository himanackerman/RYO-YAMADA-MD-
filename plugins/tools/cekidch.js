import { QueryIds, XWAPaths } from 'baileys/lib/Types/index.js'
import { getBinaryNodeChild, S_WHATSAPP_NET } from 'baileys/lib/WABinary/index.js'

const CHANNEL_URL_RE = /(?:https?:\/\/)?(?:www\.)?whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i
const NEWSLETTER_JID_RE = /^\d{10,}@newsletter$/

function extractNewsletterJidFromBuffer(content) {
  if (!content) return null

  const buf = Buffer.isBuffer(content)
    ? content
    : Buffer.from(String(content), 'utf-8')
  const rawText = buf.toString('utf-8')

  try {
    const json = JSON.parse(rawText)
    const meta =
      json?.data?.[XWAPaths.xwa2_newsletter_metadata] ||
      json?.data?.xwa2_newsletter ||
      json?.data?.result
    const jsonId = meta?.id || meta?.result?.id
    if (typeof jsonId === 'string' && NEWSLETTER_JID_RE.test(jsonId)) {
      return jsonId
    }
    if (Array.isArray(json?.errors) && json.errors.length > 0) {
      return null
    }
  } catch {}

  const fullMatch =
    rawText.match(/(120363\d{10,}@newsletter)/) ||
    rawText.match(/(\d{12,}@newsletter)/)
  if (fullMatch?.[1]) {
    return fullMatch[1]
  }

  const numericMatch = rawText.match(/(120363\d{10,})/)
  if (numericMatch?.[1]) {
    return `${numericMatch[1]}@newsletter`
  }

  return null
}

async function resolveChannelIdFromInvite(conn, inviteCode) {
  if (typeof conn?.query === 'function') {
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
                input: {
                  key: inviteCode,
                  type: 'INVITE'
                }
              }
            }),
            'utf-8'
          )
        }
      ]
    }).catch(() => null)

    const resultChild = resultNode ? getBinaryNodeChild(resultNode, 'result') : null
    const extracted = extractNewsletterJidFromBuffer(resultChild?.content)
    if (extracted) {
      return extracted
    }
  }

  if (typeof conn?.newsletterMetadata === 'function') {
    const res = await conn.newsletterMetadata('invite', inviteCode).catch(() => null)
    if (typeof res?.id === 'string' && NEWSLETTER_JID_RE.test(res.id)) {
      return res.id
    }
  }

  return null
}

const handler = async (m, { conn, text, command, isOwner }) => {
  try {
    await m.react('🆔')

    if (/^(cekidgc|cekidgrup)$/i.test(command)) {
      if (!isOwner) return m.reply('❌ Khusus owner.')
      if (!m.isGroup) return m.reply('❌ Fitur ini hanya bisa dipakai di grup.')

      const id = m.chat
      return await conn.sendMessage(m.chat, { text: `✨ *ID Grup:*\n${id}` }, { quoted: m })
    }

    if (/^(cekidch|idch)$/i.test(command)) {
      const forwardedJid =
        m.quoted?.msg?.contextInfo?.forwardedNewsletterMessageInfo?.newsletterJid ||
        m.quoted?.contextInfo?.forwardedNewsletterMessageInfo?.newsletterJid

      const sourceText = (text || m.quoted?.text || m.quoted?.caption || '').trim()

      if (!sourceText && forwardedJid && NEWSLETTER_JID_RE.test(forwardedJid)) {
        return await conn.sendMessage(m.chat, { text: `✨ *ID Channel:*\n${forwardedJid}` }, { quoted: m })
      }

      if (!sourceText) {
        return m.reply('❌ Masukkan link channel WhatsApp.')
      }

      const directJidMatch = sourceText.match(/(\d{10,}@newsletter)/)
      if (directJidMatch?.[1] && !CHANNEL_URL_RE.test(sourceText)) {
        return await conn.sendMessage(m.chat, { text: `✨ *ID Channel:*\n${directJidMatch[1]}` }, { quoted: m })
      }

      const urlMatch = sourceText.match(CHANNEL_URL_RE)
      if (!urlMatch?.[1]) {
        if (forwardedJid && NEWSLETTER_JID_RE.test(forwardedJid)) {
          return await conn.sendMessage(m.chat, { text: `✨ *ID Channel:*\n${forwardedJid}` }, { quoted: m })
        }
        return m.reply('❌ Link channel tidak valid.')
      }

      const inviteCode = urlMatch[1].trim()
      const id = await resolveChannelIdFromInvite(conn, inviteCode)

      if (!id) {
        await m.react('❌')
        return m.reply('❌ Gagal mengambil ID channel dari link tersebut. Pastikan link valid atau coba reply pesan yang diteruskan dari channel tersebut.')
      }

      return await conn.sendMessage(m.chat, { text: `✨ *ID Channel:*\n${id}` }, { quoted: m })
    }

  } catch (e) {
    console.log(e)
    m.reply('❌ Terjadi kesalahan.')
  }
}

handler.help = ['cekidgc', 'cekidgrup', 'cekidch', 'idch']
handler.tags = ['tools']
handler.command = /^(cekidgc|cekidgrup|cekidch|idch)$/i
handler.limit = false

export default handler