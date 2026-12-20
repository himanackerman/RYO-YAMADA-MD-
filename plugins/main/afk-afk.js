var handler = async (m, { text }) => {
    let user = global.db.data.users[m.sender]
    user.afk = + new Date
    user.afkReason = text
    await conn.reply(
      m.chat,
      `@${m.sender.split('@')[0]} is now AFK${text ? ': ' + text : ''}`,
      m,
      { mentions: [m.sender] }
    )
  }
  handler.help = ['afk']
  handler.tags = ['main']
  handler.command = /^afk$/i
  
  export default handler