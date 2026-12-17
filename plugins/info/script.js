let handler = async (m) => {
  await m.reply(
    `Hai kak! Lagi cari script *Ryo Yamada MD*?\n` +
    `Tersedia di:\n\n` +
    `https://github.com/himanackerman/RYO-YAMADA-MD-\n\n` +
    `Jangan lupa kasih ⭐ star di GitHub-nya ya!`
  )
}

handler.help = ['sc', 'script']
handler.tags = ['info']
handler.command = /^(sc|script)$/i

export default handler
