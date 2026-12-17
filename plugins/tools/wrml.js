/*
* Fitur   : Kalkulator Winrate Mobile Legends
* Type   : Plugin ESM
* Author : Hilman
*/

let handler = async (m, { text, usedPrefix, command }) => {
  const parts = (text || '').trim().split(/[\s|,/]+/).filter(Boolean)
  if (parts.length < 3) {
    return m.reply(
      `Contoh: ${usedPrefix + command} 100 50 60\n` +
      `(Total Match | Winrate Sekarang | Target Winrate)`
    )
  }

  const [totalMatch, currentWr, targetWr] = parts.map(Number)
  if ([totalMatch, currentWr, targetWr].some((n) => Number.isNaN(n))) {
    return m.reply('Semua parameter harus berupa angka.')
  }
  if (totalMatch <= 0 || currentWr < 0 || currentWr > 100 || targetWr <= 0 || targetWr >= 100) {
    return m.reply('Nilai tidak valid. Target winrate harus di antara 1 - 99.')
  }
  if (targetWr <= currentWr) {
    return m.reply('Target winrate harus lebih besar dari winrate sekarang.')
  }

  const totalWin = totalMatch * (currentWr / 100)
  const needed = Math.ceil((targetWr * totalMatch - 100 * totalWin) / (100 - targetWr))

  return m.reply(
    `✿ *Winrate MLBB*\n\n` +
    `• Total Match: *${totalMatch}*\n` +
    `• Winrate Sekarang: *${currentWr}%*\n` +
    `• Target Winrate: *${targetWr}%*\n\n` +
    `Kamu butuh sekitar *${needed} win tanpa kalah* (win streak) untuk mencapai *${targetWr}%*.`
  )
}

handler.help = ['wrml <match> <wr> <target>']
handler.tags = ['tools']
handler.command = /^(wrml|winrateml|winrate-mlbb)$/i
handler.limit = true

export default handler
