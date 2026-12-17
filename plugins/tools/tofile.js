import path from 'path'

const MIME_MAP = {
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.cjs': 'application/javascript',
  '.ts': 'application/typescript',
  '.json': 'application/json',
  '.html': 'text/html',
  '.css': 'text/css',
  '.py': 'text/x-python',
  '.sh': 'application/x-sh',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.xml': 'application/xml',
  '.yml': 'text/yaml',
  '.yaml': 'text/yaml'
}

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const code = m.quoted?.text
  if (!code) {
    return m.reply(
      `Reply pesan teks/kode lalu ketik:\n${usedPrefix + command} namafile.js`
    )
  }

  const fileName = (text || '').trim().replace(/[\\/]/g, '') || 'code.txt'
  const ext = path.extname(fileName).toLowerCase()
  const mimetype = MIME_MAP[ext] || 'text/plain'

  await conn.sendMessage(
    m.chat,
    {
      document: Buffer.from(code, 'utf8'),
      fileName,
      mimetype
    },
    { quoted: m }
  )
}

handler.help = ['tofile <namafile>']
handler.tags = ['tools']
handler.command = /^tofile$/i
handler.limit = true

export default handler
