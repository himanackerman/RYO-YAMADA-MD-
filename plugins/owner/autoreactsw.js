const DEFAULT_EMOJIS = ['🔥', '❤️', '👍', '✨', '😎']

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const botJid = conn.user?.jid
  const settings = (global.db.data.settings[botJid] = global.db.data.settings[botJid] || {})
  const arg = (text || '').trim()

  if (/^on$/i.test(arg)) {
    settings.autoreactsw = true
    return m.reply('✅ *Auto React SW* diaktifkan.')
  }

  if (/^off$/i.test(arg)) {
    settings.autoreactsw = false
    return m.reply('❌ *Auto React SW* dinonaktifkan.')
  }

  if (/^emoji\s+/i.test(arg)) {
    const emojis = arg.replace(/^emoji\s+/i, '').trim().split(/\s+/).filter(Boolean)
    if (!emojis.length) return m.reply(`Contoh: ${usedPrefix + command} emoji 🔥 ❤️ 👍`)
    settings.autoreactswEmojis = emojis
    return m.reply(`✅ Emoji Auto React SW diubah ke: ${emojis.join(' ')}`)
  }

  const status = settings.autoreactsw ? '✅ Aktif' : '❌ Nonaktif'
  const emojis = (settings.autoreactswEmojis?.length ? settings.autoreactswEmojis : DEFAULT_EMOJIS).join(' ')
  return m.reply(
    `✿ *Auto React SW*\n` +
    `• Status: ${status}\n` +
    `• Emoji: ${emojis}\n\n` +
    `Penggunaan:\n` +
    `• ${usedPrefix + command} on\n` +
    `• ${usedPrefix + command} off\n` +
    `• ${usedPrefix + command} emoji 🔥 ❤️ 👍`
  )
}

async function handleStatusReact(conn, m) {
  if (!m || m.key?.remoteJid !== 'status@broadcast' || m.key?.fromMe) return
  const botJid = conn.user?.jid
  const settings = global.db.data.settings?.[botJid]
  if (!settings?.autoreactsw) return

  const targetParticipant = m.key?.participant || m.participant || m.sender
  if (!targetParticipant) return

  const emojis = settings.autoreactswEmojis?.length ? settings.autoreactswEmojis : DEFAULT_EMOJIS
  const emoji = emojis[Math.floor(Math.random() * emojis.length)]

  const reactKey = {
    remoteJid: 'status@broadcast',
    fromMe: false,
    id: m.key?.id || m.id,
    participant: targetParticipant
  }

  try {
    await conn.readMessages([m.key]).catch(() => {})
    await conn.sendMessage(
      'status@broadcast',
      { react: { text: emoji, key: reactKey } },
      { statusJidList: [targetParticipant] }
    )
  } catch (e) {
    console.error('[autoreactsw]', e?.message || e)
  }
}

function bindListener(conn) {
  if (!conn || conn._autoreactswBound) return
  conn._autoreactswBound = true
  conn.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages || []) {
      if (msg?.key?.remoteJid === 'status@broadcast') {
        await handleStatusReact(conn, msg)
      }
    }
  })
}

handler.before = async function (m, { conn }) {
  bindListener(conn)
  if (m.chat === 'status@broadcast') {
    await handleStatusReact(conn, m)
  }
}

handler.help = ['autoreactsw <on/off/emoji>']
handler.tags = ['owner']
handler.command = /^(autoreactsw|reactsw)$/i
handler.owner = true

export default handler
