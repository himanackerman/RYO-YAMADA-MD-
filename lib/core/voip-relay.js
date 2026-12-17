/*
* Module  : VoIP WebRTC / DataChannel Relay
* Type    : Core ESM
* Author  : Hilman
*/

import { Buffer } from 'node:buffer'
import nodeDataChannel from 'node-datachannel'

const RELAY_FINGERPRINT =
  'F9:CA:0C:98:A3:CC:71:D6:42:CE:5A:E2:53:D2:15:20:D3:1B:BA:D8:57:A4:F0:AF:BE:0B:FB:F3:6B:0C:A0:68'

// WhatsApp Web uses UDP port 3480; some advertised 3478 relays only respond on 3480 (Baileys PR #3079).
const WEB_CLIENT_RELAY_PORT = 3480
const RELAY_CHANNEL_LABEL = 'pre-negotiated'
const RELAY_CHANNEL_OPTIONS = { negotiated: true, id: 0, maxRetransmits: 0 }
const SHED_ALL_BYTES = 120_000

/**
 * Builds the synthetic passive-relay SDP answer for WhatsApp's WebRTC DataChannel relay,
 * offering port 3480 alongside the advertised port so ICE settles on whichever answers.
 */
export function buildRelayAnswerSdp(offer, { ip, port, iceUfrag, icePwd }) {
  if (!/^[\da-f:.]+$/i.test(ip) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid relay address')
  }
  if (!/^\S+$/.test(iceUfrag) || !/^\S+$/.test(icePwd)) {
    throw new Error('Invalid relay ICE credentials')
  }

  const ports = port === WEB_CLIENT_RELAY_PORT ? [port] : [port, WEB_CLIENT_RELAY_PORT]

  return offer
    .trimEnd()
    .split(/\r?\n/)
    .filter((line) => !/^a=(?:candidate:|end-of-candidates$|ice-options:)/.test(line))
    .map((line) => {
      if (line === 'a=setup:actpass') return 'a=setup:passive'
      if (line.startsWith('a=ice-ufrag:')) return `a=ice-ufrag:${iceUfrag}`
      if (line.startsWith('a=ice-pwd:')) return `a=ice-pwd:${icePwd}`
      if (line.startsWith('a=fingerprint:')) return `a=fingerprint:sha-256 ${RELAY_FINGERPRINT}`
      if (line.startsWith('a=max-message-size:')) return 'a=max-message-size:1500'
      return line
    })
    .concat(
      ...ports.map(
        (candidatePort, index) =>
          `a=candidate:${index + 2} 1 udp ${2122262783 - index} ${ip} ${candidatePort} typ host generation 0 network-cost 5`
      ),
      'a=end-of-candidates',
      ''
    )
    .join('\r\n')
}

function openRelay(events, { timeoutMs = 15_000 }, start, cleanup) {
  return new Promise((resolve, reject) => {
    let closed = false
    let opened = false
    const finish = (reason) => {
      if (closed) return
      closed = true
      clearTimeout(timer)
      if (!opened) reject(new Error(reason ?? 'Relay channel closed before opening'))
      try {
        cleanup()
      } finally {
        events.onClose(reason)
      }
    }
    const timer = setTimeout(() => finish('Timed out opening the relay channel'), timeoutMs)
    const connection = {
      get closed() {
        return closed
      },
      open(send, bufferedAmount) {
        if (closed || opened) return
        opened = true
        clearTimeout(timer)
        resolve({
          send(packet) {
            if (!closed) send(packet)
          },
          close: () => finish(),
          bufferedAmount: () => (closed || !bufferedAmount ? 0 : bufferedAmount())
        })
      },
      packet(packet) {
        if (!closed) events.onPacket(packet)
      },
      fail: finish,
      close: () => finish()
    }
    void start(connection).catch(() => finish('Could not negotiate the relay connection'))
  })
}

/**
 * Creates a node-datachannel RelayDialer with dual-port (advertised + 3480) ICE candidates.
 */
export function createVoipRelayDialer(options = {}) {
  return (endpoint, events) => {
    let peer
    return openRelay(
      events,
      options,
      async (connection) => {
        if (connection.closed) return
        const pc = new nodeDataChannel.PeerConnection('baileys-voip-relay', {
          iceServers: [],
          disableAutoNegotiation: true
        })
        peer = pc
        pc.onStateChange((state) => {
          if (state === 'failed') connection.fail('Relay peer connection failed')
          if (state === 'closed') connection.close()
        })
        pc.onIceStateChange((state) => {
          if (state === 'failed') connection.fail('Relay ICE connection failed')
        })
        const channel = pc.createDataChannel(RELAY_CHANNEL_LABEL, {
          ...RELAY_CHANNEL_OPTIONS,
          unordered: true
        })
        channel.onOpen(() => {
          connection.open(
            (packet) => {
              if (!channel.isOpen()) return
              if (channel.bufferedAmount() > SHED_ALL_BYTES) return
              try {
                channel.sendMessageBinary(
                  Buffer.from(packet.buffer, packet.byteOffset, packet.byteLength)
                )
              } catch (error) {
                if (channel.isOpen()) throw error
              }
            },
            () => channel.bufferedAmount()
          )
        })
        channel.onClosed(() => connection.close())
        channel.onError(() => connection.fail('Relay data channel failed'))
        channel.onMessage((message) => {
          if (typeof message !== 'string') {
            connection.packet(message instanceof ArrayBuffer ? new Uint8Array(message) : message)
          }
        })
        pc.onLocalDescription((sdp) => {
          if (connection.closed) return
          try {
            pc.setRemoteDescription(buildRelayAnswerSdp(sdp, endpoint), 'answer')
          } catch {
            connection.fail('Could not negotiate the relay connection')
          }
        })
        pc.setLocalDescription('offer')
      },
      () => peer?.close()
    )
  }
}
