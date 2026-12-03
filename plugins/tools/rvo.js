/*
- Name   : Read View-Once (Raw Proto Snapshot + Cross-JID Store Scanner)
- Type   : Plugin ESM
- Base   : @whiskeysockets/baileys (ori baileys latest)
- follow  : https://whatsapp.com/channel/0029VbBhZWdGJP8HlbGaE63Q
- note    : jangan hapus wm plis hargai, aku juga pengen terkenal 🥺
- Author : Nimzz
 */
 
import * as baileys from 'baileys'
import crypto from 'node:crypto'

const {
	proto,
	extractMessageContent,
	normalizeMessageContent,
	downloadContentFromMessage,
	downloadMediaMessage
} = baileys

const STORE_LIMIT = 3000
const RECENT_LIMIT = 400
const VIEW_ONCE_KEYS = new Set([
	'viewOnceMessage',
	'viewOnceMessageV2',
	'viewOnceMessageV2Extension'
])
const CONTAINER_KEYS = new Set([
	'ephemeralMessage',
	'documentWithCaptionMessage',
	'deviceSentMessage',
	'editedMessage',
	'associatedChildMessage'
])
const MEDIA_TYPE_MAP = {
	imageMessage: 'image',
	videoMessage: 'video',
	ptvMessage: 'video',
	audioMessage: 'audio',
	stickerMessage: 'sticker',
	documentMessage: 'document'
}

const silentLogger = {
	level: 'silent',
	info() {},
	error() {},
	warn() {},
	debug() {},
	trace() {},
	child() {
		return silentLogger
	}
}

if (!globalThis.__rvoMessageStore) {
	globalThis.__rvoMessageStore = new Map()
}
if (!globalThis.__rvoHashStore) {
	globalThis.__rvoHashStore = new Map()
}
if (!globalThis.__rvoThumbStore) {
	globalThis.__rvoThumbStore = new Map()
}
if (!globalThis.__rvoRecentList) {
	globalThis.__rvoRecentList = []
}
if (!globalThis.__rvoBoundSocketsV5) {
	globalThis.__rvoBoundSocketsV5 = new WeakSet()
}

const mainConn = () => global.conn || global.mainSock

const rvoStore = globalThis.__rvoMessageStore
const rvoHashStore = globalThis.__rvoHashStore
const rvoThumbStore = globalThis.__rvoThumbStore
const rvoRecentList = globalThis.__rvoRecentList
const boundSocketsV5 = globalThis.__rvoBoundSocketsV5

function toBuffer(val) {
	if (!val) return undefined
	if (Buffer.isBuffer(val)) return val
	if (val instanceof Uint8Array) return Buffer.from(val)
	if (typeof val === 'string') {
		try {
			return Buffer.from(val, 'base64')
		} catch {
			return undefined
		}
	}
	if (val?.type === 'Buffer' && Array.isArray(val.data)) {
		return Buffer.from(val.data)
	}
	if (typeof val === 'object') {
		const keys = Object.keys(val)
		if (keys.length > 0 && keys.every(k => /^\d+$/.test(k))) {
			return Buffer.from(keys.sort((a, b) => Number(a) - Number(b)).map(k => Number(val[k])))
		}
	}
	return undefined
}

function hashBuffer(buf) {
	const b = toBuffer(buf)
	if (!b || !b.length) return ''
	return crypto.createHash('sha1').update(b).digest('hex')
}

function cloneProtoValue(val, depth = 0) {
	if (!val || typeof val !== 'object' || depth > 12) return val
	if (Buffer.isBuffer(val)) return Buffer.from(val)
	if (val instanceof Uint8Array) return Buffer.from(val)
	if (Array.isArray(val)) return val.map(v => cloneProtoValue(v, depth + 1))

	const out = {}
	for (const k of Object.keys(val)) {
		if (k.startsWith('$') || k === '__rvoRaw') continue
		out[k] = cloneProtoValue(val[k], depth + 1)
	}
	return out
}

function normalizeNode(raw) {
	if (!raw || typeof raw !== 'object') return raw
	if (typeof normalizeMessageContent === 'function') {
		return normalizeMessageContent(raw) || raw
	}
	return raw
}

function unwrapViewOncePayload(rawMessage) {
	const base = rawMessage?.__rvoRaw || rawMessage
	let cur = normalizeNode(base)
	let isViewOnce = false
	const wrappers = []

	for (let depth = 0; cur && typeof cur === 'object' && depth < 10; depth++) {
		const voKey = Object.keys(cur).find(k => VIEW_ONCE_KEYS.has(k))
		if (voKey && cur[voKey]?.message) {
			isViewOnce = true
			wrappers.push(voKey)
			cur = normalizeNode(cur[voKey].message)
			continue
		}

		const wrapKey = Object.keys(cur).find(k => CONTAINER_KEYS.has(k))
		if (wrapKey && cur[wrapKey]?.message) {
			cur = normalizeNode(cur[wrapKey].message)
			continue
		}

		break
	}

	const extracted = typeof extractMessageContent === 'function' ? extractMessageContent(cur) || cur : cur
	if (!extracted || typeof extracted !== 'object') {
		return { content: null, type: null, body: null, isViewOnce, wrappers, hasKeys: false }
	}

	if (typeof extracted.conversation === 'string') {
		return {
			content: extracted,
			type: 'conversation',
			body: extracted.conversation,
			isViewOnce,
			wrappers,
			hasKeys: true
		}
	}

	const type =
		Object.keys(extracted).find(
			k => k.endsWith('Message') && k !== 'senderKeyDistributionMessage' && k !== 'messageContextInfo'
		) || null

	const body = type ? extracted[type] : null
	if (body && typeof body === 'object' && body.viewOnce === true) {
		isViewOnce = true
	}

	const hasKeys = Boolean(body && typeof body === 'object' && body.mediaKey && (body.directPath || body.url))

	return {
		content: extracted,
		type,
		body,
		isViewOnce,
		wrappers,
		hasKeys
	}
}

function saveRawMessage(id, key, message, timestamp = 0) {
	if (!message || typeof message !== 'object') return
	const sourceMsg = message.__rvoRaw || message

	const probe = unwrapViewOncePayload(sourceMsg)
	if (!probe.isViewOnce && !probe.hasKeys) return

	const cloned = cloneProtoValue(sourceMsg)
	const parsed = unwrapViewOncePayload(cloned)

	const existing = id ? rvoStore.get(id) : null
	if (existing) {
		const existingParsed = unwrapViewOncePayload(existing.message)
		if (existingParsed.hasKeys && !parsed.hasKeys) {
			return
		}
	}

	const record = {
		id: id || key?.id || null,
		key: key ? cloneProtoValue(key) : id ? { id } : null,
		message: cloned,
		parsedType: parsed.type,
		isViewOnce: parsed.isViewOnce,
		hasKeys: parsed.hasKeys,
		messageTimestamp: Number(timestamp || Math.floor(Date.now() / 1000))
	}

	if (id) {
		rvoStore.set(id, record)
		if (rvoStore.size > STORE_LIMIT) {
			const oldest = rvoStore.keys().next().value
			rvoStore.delete(oldest)
		}
	}

	if (parsed.hasKeys) {
		const shaBuf = toBuffer(parsed.body?.fileSha256)
		if (shaBuf?.length) {
			rvoHashStore.set(shaBuf.toString('hex'), record)
			if (rvoHashStore.size > STORE_LIMIT) {
				rvoHashStore.delete(rvoHashStore.keys().next().value)
			}
		}

		const thumbHash = hashBuffer(parsed.body?.jpegThumbnail)
		if (thumbHash) {
			rvoThumbStore.set(thumbHash, record)
			if (rvoThumbStore.size > STORE_LIMIT) {
				rvoThumbStore.delete(rvoThumbStore.keys().next().value)
			}
		}

		rvoRecentList.push(record)
		if (rvoRecentList.length > RECENT_LIMIT) {
			rvoRecentList.shift()
		}
	}
}

globalThis.__rvoHooksV5 = {
	onClientPayload(message) {
		if (!message?.userAgent || message.devicePairingData) return
		const androidPlatform = proto?.ClientPayload?.UserAgent?.Platform?.ANDROID ?? 0
		message.userAgent.platform = androidPlatform
		message.userAgent.osVersion = message.userAgent.osVersion || '13'
		if ('webInfo' in message) {
			delete message.webInfo
		}
	},
	onProtoDecode(decoded) {
		if (!decoded || typeof decoded !== 'object') return
		const parsed = unwrapViewOncePayload(decoded)
		if (parsed.type && (parsed.isViewOnce || parsed.hasKeys)) {
			const snap = cloneProtoValue(decoded)
			try {
				Object.defineProperty(decoded, '__rvoRaw', {
					value: snap,
					enumerable: false,
					configurable: true
				})
			} catch {}
			if (parsed.hasKeys) {
				saveRawMessage(null, null, snap)
			}
		}
	},
	onUpsert(payload) {
		const messages = payload?.messages
		if (!Array.isArray(messages)) return
		for (const msg of messages) {
			if (msg?.message) {
				saveRawMessage(msg.key?.id, msg.key, msg.message, msg.messageTimestamp)
			}
		}
	},
	onUpdate(updates) {
		if (!Array.isArray(updates)) return
		for (const item of updates) {
			const id = item?.key?.id
			const updatedMsg = item?.update?.message
			if (id && updatedMsg && typeof updatedMsg === 'object') {
				saveRawMessage(id, item.key, updatedMsg)
			}
		}
	}
}

function installGlobalPatches() {
	try {
		const CP = proto?.ClientPayload
		if (CP && !CP.__rvoV5Patched && typeof CP.encode === 'function') {
			const origEncode = CP.encode
			CP.encode = function (message, writer) {
				try {
					globalThis.__rvoHooksV5?.onClientPayload?.(message)
				} catch {}
				return origEncode.call(this, message, writer)
			}
			CP.__rvoV5Patched = true
		}
	} catch {}

	try {
		const M = proto?.Message
		if (M && !M.__rvoV5DecodePatched && typeof M.decode === 'function') {
			const origDecode = M.decode
			M.decode = function (...args) {
				const decoded = origDecode.apply(this, args)
				try {
					globalThis.__rvoHooksV5?.onProtoDecode?.(decoded)
				} catch {}
				return decoded
			}
			M.__rvoV5DecodePatched = true
		}
	} catch {}
}

function attachSocketHooks(client) {
	installGlobalPatches()
	if (!client || typeof client !== 'object' || !client.ev) return

	if (!boundSocketsV5.has(client)) {
		boundSocketsV5.add(client)

		const upsertHandler = payload => globalThis.__rvoHooksV5?.onUpsert?.(payload)
		const updateHandler = updates => globalThis.__rvoHooksV5?.onUpdate?.(updates)

		if (typeof client.ev.prependListener === 'function') {
			client.ev.prependListener('messages.upsert', upsertHandler)
			client.ev.prependListener('messages.update', updateHandler)
		} else {
			client.ev.on('messages.upsert', upsertHandler)
			client.ev.on('messages.update', updateHandler)
		}
	}

	if (client === mainConn() && client.authState?.creds?.registered && !globalThis.__rvoReconnectedV5) {
		globalThis.__rvoReconnectedV5 = true
		setTimeout(() => {
			try {
				client.ws?.close()
			} catch {}
		}, 600)
	}
}

installGlobalPatches()
if (mainConn()) attachSocketHooks(mainConn())

function findDeepContextInfo(obj, visited = new Set(), depth = 0) {
	if (!obj || typeof obj !== 'object' || depth > 8 || visited.has(obj)) return null
	visited.add(obj)

	if (obj.contextInfo && typeof obj.contextInfo === 'object' && (obj.contextInfo.stanzaId || obj.contextInfo.quotedMessage)) {
		return obj.contextInfo
	}

	for (const k of Object.keys(obj)) {
		if (k.startsWith('$') || k === 'quoted' || k === 'conn' || k === 'sock') continue
		const val = obj[k]
		if (val && typeof val === 'object') {
			const found = findDeepContextInfo(val, visited, depth + 1)
			if (found) return found
		}
	}
	return null
}

function extractContextInfo(m) {
	return (
		m?.msg?.contextInfo ||
		m?.contextInfo ||
		findDeepContextInfo(m?.message) ||
		findDeepContextInfo(m?.quoted?.fakeObj?.message) ||
		null
	)
}

function getStanzaId(m, ctx) {
	return (
		m?.quoted?.id ||
		m?.quoted?.key?.id ||
		m?.quoted?.fakeObj?.key?.id ||
		ctx?.stanzaId ||
		''
	)
}

function jidVariants(jid) {
	if (!jid || typeof jid !== 'string') return []
	const [user, server] = jid.split('@')
	if (!server) return [jid]
	if (server === 'g.us' || server === 'broadcast' || server === 'newsletter') return [jid]
	const num = user.split(':')[0]
	return [...new Set([jid, `${num}@s.whatsapp.net`, `${num}@lid`])]
}

function searchExternalStores(client, stanzaId, jids) {
	const results = []
	const push = item => {
		if (item) results.push(item)
	}

	for (const jid of jids) {
		try {
			push(global.store?.loadMessage?.(jid, stanzaId))
		} catch {}
		try {
			push(global.crmstore?.loadMessage?.(stanzaId, jid))
		} catch {}
		try {
			push(client?.chats?.[jid]?.messages?.[stanzaId])
		} catch {}
	}

	try {
		push(global.crmstore?.loadMessageById?.(stanzaId))
	} catch {}

	return results
}

function prepareMediaForDecrypt(mediaObj) {
	const clean = { ...mediaObj }
	const mediaKey = toBuffer(mediaObj.mediaKey)
	const fileEncSha256 = toBuffer(mediaObj.fileEncSha256)
	const fileSha256 = toBuffer(mediaObj.fileSha256)

	if (mediaKey) clean.mediaKey = mediaKey
	if (fileEncSha256) clean.fileEncSha256 = fileEncSha256
	if (fileSha256) clean.fileSha256 = fileSha256

	return clean
}

async function attemptDownloadOnce(cleanNode, hkdfType, targetProtoKey, msgKey, client) {
	try {
		const stream = await downloadContentFromMessage(cleanNode, hkdfType)
		const chunks = []
		for await (const chunk of stream) chunks.push(chunk)
		const buf = Buffer.concat(chunks)
		if (buf.length > 0) return buf
	} catch {}

	const syntheticMsg = {
		key: msgKey || { remoteJid: 'status@broadcast', id: 'rvo', fromMe: false },
		message: { [targetProtoKey]: cleanNode }
	}

	const buf = await downloadMediaMessage(
		syntheticMsg,
		'buffer',
		{},
		{
			logger: silentLogger,
			reuploadRequest: client?.updateMediaMessage
		}
	)
	if (Buffer.isBuffer(buf) && buf.length > 0) return buf

	throw new Error('Buffer hasil dekripsi kosong.')
}

async function decryptMediaBuffer(mediaObj, msgType, msgKey, client) {
	const hkdfType = MEDIA_TYPE_MAP[msgType]
	if (!hkdfType) throw new Error(`Tipe media tidak didukung: ${msgType}`)

	const targetProtoKey = msgType === 'ptvMessage' ? 'videoMessage' : msgType
	const cleanNode = prepareMediaForDecrypt(mediaObj)

	try {
		return await attemptDownloadOnce(cleanNode, hkdfType, targetProtoKey, msgKey, client)
	} catch (firstErr) {
		if (typeof client?.updateMediaMessage === 'function' && msgKey?.id) {
			try {
				const retryInput = {
					key: msgKey,
					message: { [targetProtoKey]: cleanNode }
				}
				const refreshed = await client.updateMediaMessage(retryInput)
				const refreshedBody = refreshed?.message?.[targetProtoKey]
				if (refreshedBody) {
					return await attemptDownloadOnce(
						prepareMediaForDecrypt(refreshedBody),
						hkdfType,
						targetProtoKey,
						msgKey,
						client
					)
				}
			} catch {}
		}
		throw firstErr
	}
}

function collectCandidateSources(client, m, ctx, stanzaId) {
	const sources = []
	const seen = new Set()

	const pushSource = (label, msgObj, keyObj = null) => {
		if (!msgObj || typeof msgObj !== 'object') return
		const rawContainer = msgObj.message ? msgObj.message : msgObj
		const effectiveKey = keyObj || msgObj.key || null

		if (rawContainer?.__rvoRaw && !seen.has(rawContainer.__rvoRaw)) {
			seen.add(rawContainer.__rvoRaw)
			sources.push({ label: `${label}:ProtoRaw`, message: rawContainer.__rvoRaw, key: effectiveKey })
		}
		if (rawContainer && typeof rawContainer === 'object' && !seen.has(rawContainer)) {
			seen.add(rawContainer)
			sources.push({ label, message: rawContainer, key: effectiveKey })
		}
	}

	if (stanzaId) {
		const memCached = rvoStore.get(stanzaId)
		if (memCached) pushSource('RawUpsertStore', memCached.message, memCached.key)

		const chatJids = [
			...new Set(
				[
					m.chat,
					m?.quoted?.chat,
					m?.quoted?.key?.remoteJid,
					ctx?.remoteJid,
					m.sender,
					m?.quoted?.sender
				].flatMap(jidVariants)
			)
		]
		for (const ext of searchExternalStores(client, stanzaId, chatJids)) {
			pushSource('ExternalStore', ext, ext.key)
		}
	}

	const quotePreviews = [
		m?.quoted?.fakeObj?.message,
		ctx?.quotedMessage,
		m?.quoted?.message
	].filter(Boolean)

	let quotedType = null
	for (const qp of quotePreviews) {
		const p = unwrapViewOncePayload(qp)
		if (p.type && !quotedType) quotedType = p.type

		const shaBuf = toBuffer(p.body?.fileSha256)
		if (shaBuf?.length) {
			const byHash = rvoHashStore.get(shaBuf.toString('hex'))
			if (byHash) pushSource('ProtoHashStore', byHash.message, byHash.key)
		}

		const tHash = hashBuffer(p.body?.jpegThumbnail)
		if (tHash) {
			const byThumb = rvoThumbStore.get(tHash)
			if (byThumb) pushSource('ThumbHashStore', byThumb.message, byThumb.key)
		}
	}

	if (quotedType) {
		for (let i = rvoRecentList.length - 1; i >= 0; i--) {
			const rec = rvoRecentList[i]
			if (rec.parsedType === quotedType && rec.hasKeys) {
				if (!rec.key?.remoteJid || rec.key.remoteJid === m.chat || rec.id === stanzaId) {
					pushSource('RecentProtoBuffer', rec.message, rec.key)
					break
				}
			}
		}
	}

	if (m?.quoted?.fakeObj?.message) {
		pushSource('QuotedFakeObj', m.quoted.fakeObj.message, m.quoted.fakeObj.key || m.quoted.key)
	}
	if (ctx?.quotedMessage) {
		pushSource('ContextQuoted', ctx.quotedMessage, m?.quoted?.fakeObj?.key || m?.quoted?.key)
	}
	if (m?.quoted?.message) {
		pushSource('QuotedMessage', m.quoted.message, m.quoted.key)
	}

	return sources
}

const handler = async (m, extra = {}) => {
	const { conn, usedPrefix = '.', command = 'rvo' } = extra
	const client = conn || mainConn()
	attachSocketHooks(client)

	const sendText = text =>
		typeof m.reply === 'function'
			? m.reply(text)
			: client.sendMessage(m.chat, { text }, { quoted: m })

	const ctx = extractContextInfo(m)
	const stanzaId = getStanzaId(m, ctx)

	if (!m.quoted && !ctx?.quotedMessage) {
		return sendText(`Cara pengguna:\n*${usedPrefix}${command}* reply pesan viewOnce nya!`)
	}

	const candidates = collectCandidateSources(client, m, ctx, stanzaId)

	const parsedCandidates = candidates.map(src => ({
		...src,
		parsed: unwrapViewOncePayload(src.message)
	}))

	const hasAnyViewOnceFlag = parsedCandidates.some(x => x.parsed.isViewOnce)
	const validItems = parsedCandidates.filter(x => x.parsed.type)

	if (!validItems.length) {
		return sendText('Payload View-Once kosong, kirim ulang pesan sekali lihat yang baru.')
	}

	if (!hasAnyViewOnceFlag) {
		return sendText('Pesan itu bukan *View-Once!*')
	}

	const keyedMediaItems = validItems.filter(x => (x.parsed.type in MEDIA_TYPE_MAP) && x.parsed.hasKeys)
	const unkeyedMediaItems = validItems.filter(x => (x.parsed.type in MEDIA_TYPE_MAP) && !x.parsed.hasKeys)
	const nonMediaItems = validItems.filter(x => !(x.parsed.type in MEDIA_TYPE_MAP))

	let lastError = null

	for (const item of keyedMediaItems) {
		const { type, body } = item.parsed
		try {
			const buffer = await decryptMediaBuffer(body, type, item.key, client)
			const caption = body.caption || ''

			const payload =
				type === 'imageMessage'
					? { image: buffer, caption }
					: type === 'ptvMessage'
						? { video: buffer, ptv: true, mimetype: body.mimetype || 'video/mp4' }
						: type === 'videoMessage'
							? { video: buffer, caption, mimetype: body.mimetype || 'video/mp4' }
							: type === 'audioMessage'
								? {
									audio: buffer,
									mimetype: body.mimetype || 'audio/ogg; codecs=opus',
									ptt: Boolean(body.ptt)
								}
								: type === 'stickerMessage'
									? { sticker: buffer }
									: {
										document: buffer,
										mimetype: body.mimetype || 'application/octet-stream',
										fileName: body.fileName || `viewonce-${Date.now()}`,
										caption
									}

			return await client.sendMessage(m.chat, payload, { quoted: m })
		} catch (err) {
			lastError = err
		}
	}

	if (!keyedMediaItems.length && !unkeyedMediaItems.length) {
		for (const item of nonMediaItems) {
			const { type, body, content, wrappers } = item.parsed
			if (type === 'conversation' || type === 'extendedTextMessage') {
				const textVal = type === 'conversation' ? body : body?.text || body?.caption || ''
				if (!textVal) continue
				return await client.sendMessage(
					m.chat,
					{ text: `*View-Once (${wrappers[0] || 'Text'})*\n\n${textVal}` },
					{ quoted: m }
				)
			}

			if (content && typeof content === 'object') {
				try {
					const cloned = JSON.parse(JSON.stringify(content))
					if (cloned[type] && typeof cloned[type] === 'object') {
						delete cloned[type].viewOnce
					}
					return await client.relayMessage(m.chat, cloned, {})
				} catch (err) {
					lastError = err
				}
			}
		}
	}

	if (!keyedMediaItems.length && unkeyedMediaItems.length) {
		const checkedLabels = validItems.map(x => `${x.label}(keys:${x.parsed.hasKeys ? 'yes' : 'no'})`).join(', ')
		const inRvoStore = stanzaId ? rvoStore.has(stanzaId) : false
		lastError = new Error(
			`Pesan asli belum terekam di store saat dikirim (stanzaId: ${stanzaId || 'none'}, inStore: ${inRvoStore}, sumber: ${checkedLabels}). ` +
			`Kirim pesan View-Once BARU sekarang lalu reply dengan ${usedPrefix}${command}.`
		)
	}

	const thumbCandidate = validItems.find(x => x.parsed.body?.jpegThumbnail)?.parsed.body?.jpegThumbnail
	if (thumbCandidate) {
		const thumbBuf = toBuffer(thumbCandidate)
		if (thumbBuf?.length) {
			return await client.sendMessage(
				m.chat,
				{
					image: thumbBuf,
					caption: `*Thumbnail Fallback*\n> _${lastError?.message || 'Media penuh tidak tersedia.'}_`
				},
				{ quoted: m }
			)
		}
	}

	return sendText(`Gagal membongkar View-Once: ${lastError?.message || 'Media sudah kedaluwarsa atau belum terekam.'}`)
}

handler.before = async function (m, extra = {}) {
	const client = extra?.conn || this || mainConn()
	attachSocketHooks(client)

	if (!m) return false

	const id = m.key?.id || m.id
	const raw = m.message || m.fakeObj?.message
	if (id && raw && !rvoStore.has(id)) {
		saveRawMessage(id, m.key, raw, m.messageTimestamp)
	}

	return false
}

handler.help = ['readviewonce', 'rvo']
handler.tags = ['tools']
handler.command = /^(rvo|rvo2|vv|vo|readviewonce)$/i

export default handler