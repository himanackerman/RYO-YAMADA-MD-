/*
 * Fitur   : antiswgc
 * Type   : Plugin ESM
 * Author : Hilman
 * 
*/

import { isGroupStatusMessage } from 'baileys'

function detectGroupStatus(m) {
  if (!m) return false
  try {
    if (isGroupStatusMessage(m)) return true
  } catch {}

  if (m.mtype === 'groupStatusMessageV2' || m.mtype === 'groupStatusMessage') return true
  if (m.msg?.contextInfo?.isGroupStatus === true) return true

  const inner = m.message?.ephemeralMessage?.message || m.message
  if (inner?.groupStatusMessageV2?.message || inner?.groupStatusMessage?.message) return true

  return false
}

let handler = async (m, { args, isAdmin, isOwner, usedPrefix, command }) => {
  if (!m.isGroup) return m.reply('Fitur ini hanya dapat digunakan dalam grup.')
  if (!(isAdmin || isOwner)) return m.reply('Maaf, fitur ini hanya dapat digunakan oleh admin grup.')

  global.db.data.chats = global.db.data.chats || {}
  global.db.data.chats[m.chat] = global.db.data.chats[m.chat] || {}

  const option = (args[0] || '').toLowerCase()
  if (!option) {
    const status = global.db.data.chats[m.chat].antiswgc ? 'aktif ✅' : 'nonaktif ❌'
    return m.reply(`Status *Anti Status Grup (SWGC)*: ${status}\nGunakan:\n${usedPrefix + command} on / off`)
  }

  if (option === 'on') {
    if (global.db.data.chats[m.chat].antiswgc) {
      return m.reply('Anti Status Grup (SWGC) sudah aktif.')
    }
    global.db.data.chats[m.chat].antiswgc = true
    return m.reply('✅ Anti Status Grup (SWGC) berhasil diaktifkan.')
  }

  if (option === 'off') {
    if (!global.db.data.chats[m.chat].antiswgc) {
      return m.reply('Anti Status Grup (SWGC) sudah nonaktif.')
    }
    global.db.data.chats[m.chat].antiswgc = false
    return m.reply('❌ Anti Status Grup (SWGC) berhasil dinonaktifkan.')
  }

  return m.reply(`Opsi tidak valid.\nGunakan:\n${usedPrefix + command} on / off`)
}

handler.before = async (m, { conn, isBotAdmin, isAdmin, isOwner, usedPrefix }) => {
  if (!m.isGroup || !isBotAdmin) return
  if (m.fromMe || m.isBaileys) return

  if (typeof m.text === 'string') {
    const txt = m.text.toLowerCase()
    if (txt.startsWith((usedPrefix || '.') + 'antiswgc')) return
  }

  global.db.data.chats = global.db.data.chats || {}
  const chat = (global.db.data.chats[m.chat] = global.db.data.chats[m.chat] || {})
  if (!chat.antiswgc) return

  if (!detectGroupStatus(m)) return
  if (isAdmin || isOwner) return

  try {
    await conn.sendMessage(
      m.chat,
      {
        delete: {
          remoteJid: m.chat,
          fromMe: false,
          id: m.key.id,
          participant: m.key?.participant || m.sender
        }
      },
      { groupStatus: true }
    )
  } catch (e) {
    console.error('[antiswgc] Gagal menghapus status grup:', e?.message || e)
  }

  const senderId = m.sender || m.key?.participant || ''
  const tagUser = senderId ? `@${senderId.split('@')[0]}` : 'Member'

  return conn.sendMessage(m.chat, {
    text: `*– Anti Status Grup –*\n${tagUser}, dilarang mengirim status grup di grup ini.`,
    mentions: senderId ? [senderId] : []
  })
}

handler.command = /^antiswgc$/i
handler.help = ['antiswgc']
handler.tags = ['group']
handler.group = true
handler.admin = true
handler.botAdmin = true

export default handler