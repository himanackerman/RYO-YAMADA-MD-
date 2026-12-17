import { CallStatus } from 'baileys-voip'
import {
  YT_URL_RE,
  activePlayers,
  attachCallLifecycle,
  formatCallFailMessage,
  isSupportedMediaMessage,
  playAudioOnCall,
  resetRelayTrace,
  resolveAudioInput,
  resolveTargets,
  stopCallAudio,
  waitForCallActive
} from '../../lib/core/voip-audio.js'

const CALL_LINK_RE = /https?:\/\/call\.whatsapp\.com\/\S+/i
const DIRECT_TARGET_TOKEN_RE = /^(?:(?:\+?62|08)\d{7,}|[0-9]{8,15}@s\.whatsapp\.net|\d+(?:-\d+)?@g\.us|[^\s@]+@lid)$/i

// Call grup jadi "Active" begitu bot masuk, jadi tunggu sampai ada orang lain yang gabung
async function waitForGroupJoin(call, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (call.status === CallStatus.Ended) throw new Error('Call grup sudah berakhir.')
    if ((call.participants?.length || 0) > 1) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error('Tidak ada anggota yang gabung.')
}

function parseCallPlayInput(m, safeText) {
  const trimmed = safeText.trim()

  // ".callplay gc <lagu>" atau ".callplay <id>@g.us <lagu>"
  const group = trimmed.match(/^(gc|grup|\d+(?:-\d+)?@g\.us)(?:\s*\|\s*|\s+|$)([\s\S]*)$/i)
  if (group) {
    const jid = group[1].includes('@') ? group[1] : (m.isGroup ? m.chat : '')
    if (jid) return { mode: 'call', link: '', targets: [jid], audioArg: group[2].trim() }
  }

  if (trimmed.includes('|')) {
    const [left = '', ...right] = trimmed.split('|')
    const targetRaw = left.trim()
    const audioArg = right.join('|').trim()
    const linkMatch = targetRaw.match(CALL_LINK_RE)
    if (linkMatch) {
      return { mode: 'join', link: linkMatch[0], targets: [], audioArg }
    }
    const targets = resolveTargets(m, targetRaw)
    if (targets.length) {
      return { mode: 'call', link: '', targets, audioArg }
    }
  }

  const tokens = trimmed ? trimmed.split(/\s+/) : []
  const firstTok = tokens[0] || ''

  if (CALL_LINK_RE.test(firstTok)) {
    return { mode: 'join', link: firstTok, targets: [], audioArg: tokens.slice(1).join(' ').trim() }
  }

  // Support ".callplay @tag judul lagu" or ".callplay 628xxx judul lagu" without "|"
  if (m.mentionedJid?.length && firstTok.startsWith('@')) {
    const rest = tokens.slice(1).join(' ').trim()
    // If multiple consecutive @mentions exist, keep all mentioned JIDs as targets
    let idx = 0
    while (idx < tokens.length && tokens[idx].startsWith('@')) idx++
    return {
      mode: 'call',
      link: '',
      targets: m.mentionedJid,
      audioArg: tokens.slice(idx).join(' ').trim() || rest
    }
  }

  if (firstTok && DIRECT_TARGET_TOKEN_RE.test(firstTok)) {
    const targets = resolveTargets(m, firstTok)
    if (targets.length) {
      return {
        mode: 'call',
        link: '',
        targets,
        audioArg: tokens.slice(1).join(' ').trim()
      }
    }
  }

  return { mode: 'active', link: '', targets: [], audioArg: trimmed }
}

let handler = async (m, { conn, text = '', _args = [], usedPrefix = '.', command = '' }) => {
  if (!conn.calls) {
    return m.reply(
      'Manager VoIP (`conn.calls`) belum aktif di socket ini.\nPastikan `lib/core/simple.js` sudah terpasang `createCallManager` lalu restart bot.'
    )
  }

  const safeText = Array.isArray(_args) && _args.length
    ? _args.join(' ')
    : (typeof text === 'string' ? text : '')

  const cmd = command.toLowerCase()
  const active = [...conn.calls.active.values()]
  const activeCall = active.find((c) => c.status === CallStatus.Active) || active[0]

  if (cmd === 'callpause' || cmd === 'callresume' || cmd === 'callstop' || cmd === 'callvol') {
    if (!activeCall) {
      return m.reply(`Tidak ada panggilan aktif. Mulai langsung pakai ${usedPrefix}callplay @tag | <lagu>.`)
    }
    const current = activePlayers.get(activeCall)
    if (!current) {
      return m.reply(`Belum ada audio yang diputar di call \`${activeCall.id}\`.`)
    }

    if (cmd === 'callpause') {
      const ok = current.player?.pause?.()
      return m.reply(ok ? `⏸️ Audio dijeda (${current.label}).` : 'Audio sedang tidak bisa dijeda.')
    }
    if (cmd === 'callresume') {
      const ok = current.player?.unpause?.()
      return m.reply(ok ? `▶️ Melanjutkan audio (${current.label}).` : 'Audio sedang tidak dijeda.')
    }
    if (cmd === 'callstop') {
      stopCallAudio(activeCall)
      return m.reply(`⏹️ Audio dihentikan dari call \`${activeCall.id}\`.`)
    }
    const pct = Number(safeText.trim())
    if (!Number.isFinite(pct) || pct < 0 || pct > 200) {
      const nowPct = Math.round((current.resource?.volume?.volume ?? 1) * 100)
      return m.reply(`Volume saat ini: *${nowPct}%*\nGunakan: ${usedPrefix}callvol <0-200>`)
    }
    if (!current.resource?.volume) {
      return m.reply('Resource audio saat ini tidak mendukung pengaturan volume.')
    }
    current.resource.volume.setVolume(pct / 100)
    return m.reply(`🔊 Volume audio diatur ke *${Math.round(pct)}%*.`)
  }

  // Shortcuts: .callplay pause | resume | stop
  const sub = safeText.trim().toLowerCase()
  if (sub === 'pause' || sub === 'resume' || sub === 'stop') {
    if (!activeCall) return m.reply('Tidak ada panggilan aktif.')
    const current = activePlayers.get(activeCall)
    if (!current) return m.reply(`Belum ada audio yang diputar di call \`${activeCall.id}\`.`)
    if (sub === 'pause') return m.reply(current.player?.pause?.() ? `⏸️ Dijeda: ${current.label}` : 'Tidak bisa menjeda.')
    if (sub === 'resume') return m.reply(current.player?.unpause?.() ? `▶️ Dilanjutkan: ${current.label}` : 'Audio tidak dijeda.')
    stopCallAudio(activeCall)
    return m.reply(`⏹️ Audio dihentikan dari call \`${activeCall.id}\`.`)
  }

  const parsed = parseCallPlayInput(m, safeText)
  const hasMediaReply = isSupportedMediaMessage(m.quoted) || isSupportedMediaMessage(m)

  if (parsed.mode === 'join' || parsed.mode === 'group') {
    return m.reply(
      `Callplay saat ini hanya mendukung panggilan per orang (1-on-1):\n` +
      `• ${usedPrefix}callplay <nomor/tag> | <judul lagu>\n` +
      `• ${usedPrefix}callplay <judul lagu> *(saat call aktif)*`
    )
  }

  if (parsed.mode === 'active' && !parsed.audioArg && !hasMediaReply) {
    return m.reply(
      `Format *${usedPrefix}callplay*:\n` +
      `• ${usedPrefix}callplay swim chase atlantic *(otomatis call kamu / target reply)*\n` +
      `• ${usedPrefix}callplay @tag | swim chase atlantic\n` +
      `• ${usedPrefix}callplay 628xxx | https://youtu.be/...\n` +
      `• Reply audio/VN lalu ketik ${usedPrefix}callplay [@tag]\n` +
      `• Kontrol: ${usedPrefix}callpause | ${usedPrefix}callresume | ${usedPrefix}callvol <0-200> | ${usedPrefix}callstop | ${usedPrefix}hangup`
    )
  }

  if (parsed.mode === 'active' && !activeCall) {
    const defaultTarget = !m.isGroup && m.chat
      ? m.chat
      : (m.quoted?.sender && !m.quoted.fromMe ? m.quoted.sender : (m.sender || ''))
    if (!defaultTarget) {
      return m.reply(
        `Belum ada panggilan aktif dan target tidak ditemukan.\nGunakan: ${usedPrefix}callplay @tag | ${parsed.audioArg || 'judul lagu'}`
      )
    }
    parsed.mode = 'call'
    parsed.targets = [defaultTarget]
  }

  let audioSource = null
  let call = null
  try {
    if (parsed.audioArg && !/^https?:\/\//i.test(parsed.audioArg)) {
      await m.reply(`🔍 Menyiapkan lagu "${parsed.audioArg}" dari YouTube...`)
    } else if (YT_URL_RE.test(parsed.audioArg)) {
      await m.reply('🕒 Menyiapkan audio YouTube...')
    }

    audioSource = await resolveAudioInput(m, parsed.audioArg)
    if (!audioSource) {
      return m.reply('Sertakan judul lagu, link YouTube/audio, atau reply audio/VN.')
    }

    // Mode 1: Play directly into an active call
    if (parsed.mode === 'active') {
      playAudioOnCall(activeCall, audioSource, (err) => {
        m.reply(`⚠️ Audio call berhenti error: ${err?.message || err}`).catch(() => {})
      })
      return m.reply(`▶️ Memutar *${audioSource.label}* ke call \`${activeCall.id}\`.`)
    }

    // Mode 2: Download finished first -> now place/join call so audio plays immediately when picked up
    resetRelayTrace(conn.calls)
    if (parsed.mode === 'join') {
      await m.reply(`📞 Lagu siap (*${audioSource.label}*), masuk ke call link...`)
      call = await conn.calls.joinCallLink(parsed.link)
      attachCallLifecycle(call)
      await waitForCallActive(call, 60_000)
    } else {
      const targets = parsed.targets
      if (targets.length === 1 && targets[0].endsWith('@g.us')) {
        await m.reply(`📞 Lagu siap (*${audioSource.label}*), menyiapkan link call grup...`)
        // placeGroupCall sementara dilewati: di baileys-voip 0.1.2 HP berdering lalu call langsung mati
        const joinTimeout = 120_000
        const link = await conn.calls.createCallLink('audio')
        await conn.sendMessage(targets[0], {
          text: `📞 Gabung lewat link ini (maks 2 menit):\n${link.url}`
        })
        call = await conn.calls.joinCallLink(link.url)
        attachCallLifecycle(call)
        call.on('waitingRoom', async (room) => {
          if (!room.isAdmin) return
          for (const user of room.users) await call.admit(user.jid).catch(() => {})
        })
        await waitForCallActive(call, joinTimeout)
        await waitForGroupJoin(call, joinTimeout)
      } else {
        const [firstTarget, ...extraTargets] = targets
        await m.reply(
          `📞 Lagu siap (*${audioSource.label}*), memanggil ${firstTarget}${extraTargets.length ? ` (+${extraTargets.length} undangan)` : ''}...\nMenunggu diangkat (maks 45 detik).`
        )
        call = await conn.calls.place(firstTarget)
        attachCallLifecycle(call)
        await waitForCallActive(call, 45_000)

        for (const extraJid of extraTargets) {
          await call.invite(extraJid).catch((err) => {
            console.error(`[callplay] invite ${extraJid} gagal:`, err?.message || err)
          })
        }
      }
    }

    playAudioOnCall(call, audioSource, (err) => {
      m.reply(`⚠️ Audio call berhenti error: ${err?.message || err}`).catch(() => {})
    })
    return m.reply(
      `✅ Call tersambung (\`${call.id}\`) & langsung memutar *${audioSource.label}*.\nGunakan ${usedPrefix}hangup untuk menutup.`
    )
  } catch (e) {
    if (audioSource?.cleanup && (!call || !activePlayers.has(call))) {
      await audioSource.cleanup()
    }
    if (call && call.status !== CallStatus.Ended) {
      await call.hangup().catch(() => {})
    }
    const prefix = parsed.mode === 'active' ? 'Gagal memutar audio ke call' : 'Callplay gagal tersambung'
    return m.reply(formatCallFailMessage(prefix, call, e, conn.calls))
  }
}

handler.help = ['callplay', 'callpause', 'callresume', 'callstop', 'callvol']
handler.tags = ['owner']
handler.command = ['callplay', 'callpause', 'callresume', 'callstop', 'callvol']
handler.owner = true

export default handler