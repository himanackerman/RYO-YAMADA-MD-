/*
* Module  : VoIP Audio Helper (Call & Callplay)
* Type    : Core ESM
* Author  : Hilman
*/

import { spawn } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  AudioPlayerStatus,
  CallStatus,
  FRAME_SAMPLES,
  SAMPLE_RATE,
  StreamType,
  createAudioPlayer,
  createAudioResource
} from 'baileys-voip'
import {
  downloadYoutube,
  fetchYoutubeMediaBuffer,
  searchYoutube
} from '../scrape/youtube.js'

export const YT_URL_RE =
  /(?:youtu\.be\/|(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([a-zA-Z0-9_-]{11})/i

export const activePlayers = new WeakMap()

export function normalizeJidToken(raw = '') {
  const value = raw.trim()
  if (!value) return ''
  if (value.endsWith('@s.whatsapp.net') || value.endsWith('@lid') || value.endsWith('@g.us')) {
    return value
  }
  let digits = value.replace(/[^0-9]/g, '')
  if (!digits) return ''
  if (digits.startsWith('0')) digits = '62' + digits.slice(1)
  return `${digits}@s.whatsapp.net`
}

export function resolveTargets(m, targetText = '') {
  const cleaned = (typeof targetText === 'string' ? targetText : '').trim()
  const mentioned = Array.isArray(m.mentionedJid) ? m.mentionedJid.filter(Boolean) : []

  if (!cleaned) {
    if (mentioned.length) return mentioned
    if (m.quoted?.sender) return [m.quoted.sender]
    return []
  }

  if (cleaned.includes(',')) {
    const parts = cleaned.split(',').map((item) => item.trim()).filter(Boolean)
    const jids = parts.map(normalizeJidToken).filter(Boolean)
    return jids.length ? jids : mentioned
  }

  if (mentioned.length && cleaned.split(/\s+/).every((tok) => tok.startsWith('@'))) {
    return mentioned
  }

  const single = normalizeJidToken(cleaned)
  if (single) return [single]
  return mentioned
}

export function getMediaMime(msg) {
  if (!msg) return ''
  const mtype = msg.mediaType || msg.mtype || ''
  const inner = mtype && msg.mediaMessage?.[mtype]
  return msg.mimetype || inner?.mimetype || msg.msg?.mimetype || ''
}

export function isSupportedMediaMessage(msg) {
  if (!msg) return false
  const mtype = msg.mediaType || msg.mtype || ''
  const mime = getMediaMime(msg)
  if (/^(audio|video|ptv)Message$/i.test(mtype)) return true
  return /^(audio|video)\//i.test(mime) || /(ogg|opus|mp3|mpeg|wav|aac|m4a|mp4|webm)/i.test(mime)
}

function guessMediaExt(mime = '') {
  if (/ogg|opus/i.test(mime)) return '.ogg'
  if (/mpeg|mp3/i.test(mime)) return '.mp3'
  if (/mp4|m4a|aac/i.test(mime)) return '.m4a'
  if (/wav/i.test(mime)) return '.wav'
  if (/webm/i.test(mime)) return '.webm'
  return '.bin'
}

function transcodeToPcmFile(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    const ffmpegBin = process.env.FFMPEG_PATH || 'ffmpeg'
    const proc = spawn(
      ffmpegBin,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inputPath,
        '-af',
        'highpass=f=80,dynaudnorm=f=150:g=15,alimiter=limit=0.95',
        '-f',
        's16le',
        '-ar',
        String(SAMPLE_RATE),
        '-ac',
        '1',
        outputPath
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    )
    let stderr = ''
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    proc.once('error', reject)
    proc.once('close', (code) => {
      if (code === 0) return resolve()
      reject(new Error(`FFmpeg gagal decode audio (exit ${code})${stderr ? `: ${stderr.trim()}` : ''}`))
    })
  })
}

async function bufferToPcmAudioSource(buffer, mime = '', title = 'audio') {
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new Error('File media audio kosong.')
  }

  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const rawPath = path.join(os.tmpdir(), `voip-${id}${guessMediaExt(mime)}`)
  const pcmPath = path.join(os.tmpdir(), `voip-${id}.pcm`)
  const cleanup = () => fs.promises.unlink(pcmPath).catch(() => {})

  await fs.promises.writeFile(rawPath, buffer)
  try {
    await transcodeToPcmFile(rawPath, pcmPath)
  } finally {
    await fs.promises.unlink(rawPath).catch(() => {})
  }

  const pcmData = await fs.promises.readFile(pcmPath)
  if (!pcmData.length) {
    await cleanup()
    throw new Error('Audio hasil konversi FFmpeg kosong (0 byte).')
  }

  // Prepend 240 ms of silence so peer speaker route is open before first audio words
  const silencePad = Buffer.alloc(FRAME_SAMPLES * 2 * 4)
  await fs.promises.writeFile(pcmPath, Buffer.concat([silencePad, pcmData]))

  const durationSec = Math.max(1, Math.round(pcmData.length / (SAMPLE_RATE * 2)))
  return {
    input: pcmPath,
    inputType: StreamType.Raw,
    label: `${title} (~${durationSec}d)`,
    cleanup
  }
}

async function resolveYoutubeAudio(queryOrUrl) {
  let targetUrl = ''
  let title = ''

  const ytMatch = String(queryOrUrl || '').match(YT_URL_RE)
  if (ytMatch) {
    targetUrl = `https://www.youtube.com/watch?v=${ytMatch[1]}`
  } else {
    const results = await searchYoutube(queryOrUrl)
    const video = results?.[0]
    if (!video?.url) {
      throw new Error(`Lagu "${queryOrUrl}" tidak ditemukan di YouTube.`)
    }
    targetUrl = video.url
    title = video.title || ''
  }

  let dl = null
  let fetched = null
  let lastErr = null

  try {
    dl = await downloadYoutube(targetUrl, 'audio', '128')
    if (dl?.downloadUrl) {
      fetched = await fetchYoutubeMediaBuffer(dl.downloadUrl, dl.headers || {})
    }
  } catch (err) {
    lastErr = err
  }

  if (!fetched?.buffer?.length && global.APIs?.faa) {
    try {
      const apiUrl = `${global.APIs.faa}/faa/ytmp3?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(25000) })
      const json = res.ok ? await res.json().catch(() => null) : null
      if (json?.status && json?.result?.mp3) {
        title = title || json.result.title || ''
        fetched = await fetchYoutubeMediaBuffer(json.result.mp3)
      }
    } catch (err) {
      lastErr = err
    }
  }

  if (!fetched?.buffer?.length) {
    throw lastErr || new Error('Gagal mengunduh audio YouTube.')
  }

  return await bufferToPcmAudioSource(
    fetched.buffer,
    fetched.mime,
    title || dl?.title || 'YouTube Audio'
  )
}

export async function resolveAudioInput(m, rawAudioArg = '') {
  const arg = rawAudioArg.trim()
  if (arg) {
    if (YT_URL_RE.test(arg)) {
      return await resolveYoutubeAudio(arg)
    }
    if (/^https?:\/\//i.test(arg)) {
      return { input: arg, inputType: StreamType.Arbitrary, label: arg, cleanup: null }
    }
    return await resolveYoutubeAudio(arg)
  }

  const mediaMsg = isSupportedMediaMessage(m.quoted)
    ? m.quoted
    : (isSupportedMediaMessage(m) ? m : null)

  if (!mediaMsg) return null
  if (typeof mediaMsg.download !== 'function') {
    throw new Error('Media terdeteksi tapi fungsi download() tidak tersedia.')
  }

  const buffer = await mediaMsg.download()
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new Error('Gagal mengunduh media audio.')
  }

  return await bufferToPcmAudioSource(buffer, getMediaMime(mediaMsg), 'media reply')
}

export function stopCallAudio(call) {
  const current = activePlayers.get(call)
  if (!current) return
  activePlayers.delete(call)
  try {
    current.subscription?.unsubscribe?.()
  } catch {}
  try {
    current.player?.stop?.()
  } catch {}
  if (current.cleanup) {
    Promise.resolve(current.cleanup()).catch(() => {})
  }
}

export function playAudioOnCall(call, audioSource, onError) {
  stopCallAudio(call)
  if (call.muted) {
    call.setMuted(false).catch(() => {})
  }

  const player = createAudioPlayer()
  const resource = createAudioResource(audioSource.input, {
    inputType: audioSource.inputType ?? StreamType.Arbitrary,
    inlineVolume: true
  })
  const subscription = call.subscribe(player)
  const entry = {
    player,
    resource,
    subscription,
    cleanup: audioSource.cleanup,
    label: audioSource.label
  }
  activePlayers.set(call, entry)

  let hasStarted = false
  player.on('stateChange', (oldState, newState) => {
    // state change tracked silently
    if (newState.status === AudioPlayerStatus.Playing) {
      hasStarted = true
    } else if (newState.status === AudioPlayerStatus.Idle) {
      if (resource.error) {
        console.error('[voip-resource]', resource.error?.message || resource.error)
        onError?.(resource.error)
      }
      if ((hasStarted || resource.error) && activePlayers.get(call) === entry) {
        stopCallAudio(call)
      }
    }
  })

  player.on('error', (err) => {
    console.error('[voip-player]', err?.message || err)
    onError?.(err)
    if (activePlayers.get(call) === entry) {
      stopCallAudio(call)
    }
  })

  player.play(resource)
  return player
}

function pushCallTrace(call, entry) {
  if (!call) return
  if (!Array.isArray(call._trace)) call._trace = []
  call._trace.push(entry)
  if (call._trace.length > 15) call._trace.shift()
}

export function attachCallLifecycle(call) {
  if (call._ryoLifecycleAttached) return
  call._ryoLifecycleAttached = true
  pushCallTrace(call, `init:${call.status}`)

  call.on('error', (err) => {
    const msg = err?.message || String(err)
    pushCallTrace(call, `error:${msg}`)
    console.error(`[voip-call:${call.id}] error:`, msg)
  })

  call.on('debug', (event) => {
    if (!event?.type) return
    const extra = event.reason || event.code || event.detail || ''
    const label = extra ? `${event.type}(${extra})` : event.type
    if (event.type !== 'waitingRoomUpdated' && event.type !== 'groupUpdated') {
      pushCallTrace(call, `dbg:${label}`)
      // debug trace recorded in trace array
    }
  })

  call.on('stateChange', (oldState, newState) => {
    const line = `${oldState.status}->${newState.status}`
    pushCallTrace(call, line)
    // state transition recorded in trace array
    if (newState.status === CallStatus.Ended) {
      stopCallAudio(call)
    }
  })
}

export function waitForCallActive(call, timeoutMs) {
  if (call.status === CallStatus.Active) return Promise.resolve(call)
  if (call.status === CallStatus.Ended) return Promise.reject(new Error('Panggilan berakhir sebelum tersambung'))

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error(`Timeout ${Math.round(timeoutMs / 1000)} detik (status terakhir: ${call.status})`))
    }, timeoutMs)

    const onStateChange = (_oldState, newState) => {
      if (newState.status === CallStatus.Active) {
        cleanup()
        resolve(call)
      } else if (newState.status === CallStatus.Ended) {
        cleanup()
        reject(new Error('Panggilan berakhir sebelum tersambung'))
      }
    }

    const cleanup = () => {
      clearTimeout(timer)
      call.off('stateChange', onStateChange)
    }

    call.on('stateChange', onStateChange)
  })
}

export function formatEndReason(call) {
  const reason = call?.state?.endReason
  if (!reason) return 'panggilan berakhir'
  if (reason.by === 'peer') return `ditolak/diakhiri lawan (${reason.reason || 'peer'})`
  if (reason.by === 'local') return 'diakhiri oleh bot'
  if (reason.by === 'connection') return 'koneksi WhatsApp terputus'
  if (reason.by === 'media') return `gangguan media (${reason.reason})`
  return reason.by
}

export function formatCallFailMessage(prefix, call, err, callsManager) {
  const lastStatus = call?.status
  const trace = call?._trace?.slice(-6).join(' | ')
  const detail = call?.status === CallStatus.Ended ? formatEndReason(call) : err.message
  const traceLine = trace ? `\nTrace (${lastStatus}): ${trace}` : ''
  const endpointLine = callsManager?._lastRelayEndpoint ? `\nEndpoint: ${callsManager._lastRelayEndpoint}` : ''
  const relayInfo = callsManager?._relayTrace?.length
    ? `\nRelay: ${callsManager._relayTrace.slice(-10).join(' | ')}`
    : ''
  return `${prefix}: ${detail}${traceLine}${endpointLine}${relayInfo}`
}

export function resetRelayTrace(callsManager) {
  if (!callsManager) return
  if (callsManager._relayTrace) callsManager._relayTrace.length = 0
  callsManager._lastRelayEndpoint = ''
}
