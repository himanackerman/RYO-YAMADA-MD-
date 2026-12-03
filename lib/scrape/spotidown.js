/**
 * Scraper : Spotify Downloader & Search
 * base : https://spotidown.app
 * creator : hilman
 * channel : https://whatsapp.com/channel/0029VbAYjQgKrWQulDTYcg2K
 */

export async function scrapeSpotify(queryOrUrl) {
  const cookieJar = new Map()

  const updateCookies = (res) => {
    let setCookie = res.headers.getSetCookie?.() || res.headers.get('set-cookie')
    if (!setCookie) return
    if (typeof setCookie === 'string') setCookie = [setCookie]
    for (const c of setCookie) {
      const parts = c.split(';')[0].split('=')
      if (parts.length >= 2) {
        cookieJar.set(parts[0].trim(), parts.slice(1).join('=').trim())
      }
    }
  }

  const getCookieHeader = () => {
    return [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
  }

  const baseHeaders = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    Origin: 'https://spotidown.app',
    Referer: 'https://spotidown.app/',
    'X-Requested-With': 'XMLHttpRequest'
  }

  const initRes = await fetch('https://spotidown.app/', {
    headers: { 'User-Agent': baseHeaders['User-Agent'] }
  })
  updateCookies(initRes)

  const actionRes = await fetch('https://spotidown.app/action', {
    method: 'POST',
    headers: {
      ...baseHeaders,
      Cookie: getCookieHeader(),
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Accept: 'application/json, text/javascript, */*; q=0.01'
    },
    body: new URLSearchParams({
      url: queryOrUrl,
      'g-recaptcha-response': ''
    }).toString()
  })
  updateCookies(actionRes)

  const actionJson = await actionRes.json().catch(() => null)
  if (!actionJson?.data) return null

  const forms = [
    ...actionJson.data.matchAll(
      /<form[^>]*name=["']submitspurl["'][^>]*>([\s\S]*?)<\/form>/gi
    )
  ]

  if (!forms.length) return null

  const firstFormHtml = forms[0][1]
  const dataMatch = firstFormHtml.match(/name="data"\s+value=['"]([^'"]+)['"]/i)
  const tokenMatch = firstFormHtml.match(/name="token"\s+value=['"]([^'"]+)['"]/i)
  const baseMatch = firstFormHtml.match(/name="base"\s+value=['"]([^'"]+)['"]/i)

  if (!dataMatch || !tokenMatch) return null

  let meta = {}
  try {
    meta = JSON.parse(Buffer.from(dataMatch[1], 'base64').toString('utf-8'))
  } catch (_) {}

  const spotifyUrl = meta.tid
    ? `https://open.spotify.com/track/${meta.tid}`
    : baseMatch?.[1] || queryOrUrl

  const trackRes = await fetch('https://spotidown.app/action/track', {
    method: 'POST',
    headers: {
      ...baseHeaders,
      Cookie: getCookieHeader(),
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Accept: 'application/json, text/javascript, */*; q=0.01'
    },
    body: new URLSearchParams({
      data: dataMatch[1],
      base: baseMatch ? baseMatch[1] : queryOrUrl,
      token: tokenMatch[1]
    }).toString()
  })
  updateCookies(trackRes)

  const trackJson = await trackRes.json().catch(() => null)
  if (!trackJson?.data) return null

  const dlLinks = [
    ...trackJson.data.matchAll(
      /href="(https:\/\/rapid\.spotidown\.app\/v2\?token=[^"]+)"/gi
    )
  ].map((m) => m[1])

  if (!dlLinks.length || !dlLinks[0]) return null

  return {
    url: spotifyUrl,
    title: meta.name || 'Unknown Title',
    artist: meta.artist || 'Unknown Artist',
    album: meta.album || '-',
    duration: meta.duration || '-',
    releaseYear: meta.date || '-',
    cover: meta.cover || null,
    download: {
      mp3: dlLinks[0],
      coverHd: dlLinks[1] || null
    }
  }
}
