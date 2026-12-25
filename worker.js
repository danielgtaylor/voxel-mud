// Cloudflare terminates HTTPS for the launcher. GitHub Actions publishes
// the files to the default Pages URL, which has its own valid certificate.
const origin = 'https://danielgtaylor.github.io/voxel-mud'
const site = 'https://voxelmud.com'

// The apps are hosted separately and usually work when the launcher can't.
const unavailable = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>VoxelMud is taking a short break</title>
<style>
  body { max-width: 30rem; margin: 15vh auto; padding: 0 1.5rem; color: #fff5dd; background: #492819; font: 1.1rem/1.5 system-ui, sans-serif }
  a { display: inline-block; padding: .6rem 1rem .6rem 0; color: #ffe594 }
</style>
<h1>VoxelMud is taking a short break</h1>
<p>The launcher can’t be reached right now. You can still open the apps:</p>
<p><a href="https://rift.voxelmud.com/">Rift</a> <a href="https://drip.voxelmud.com/">Drip</a> <a href="https://prism.voxelmud.com/">Prism</a></p>
<p><a href="https://voxelmud.com/">Try the launcher again</a></p>
</html>
`

// Someone opening a page, not a script, image or video range within one.
function isNavigation({ headers }) {
  if (headers.has('Range')) return false
  const dest = headers.get('Sec-Fetch-Dest')
  return dest ? dest === 'document' : /\btext\/html\b/i.test(headers.get('Accept') ?? '')
}

export default {
  async fetch(request) {
    const url = new URL(request.url)
    if (url.origin !== site) {
      return Response.redirect(site + url.pathname + url.search, 308)
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }

    // Preserve video seeking and cache validation without forwarding cookies.
    const headers = new Headers()
    for (const name of ['Range', 'If-Range', 'If-None-Match', 'If-Modified-Since']) {
      if (request.headers.has(name)) headers.set(name, request.headers.get(name))
    }
    // Pages updates its own CDN on deploy. A second cache in Cloudflare
    // can serve an old script alongside a newer homepage for hours.
    const load = () => fetch(origin + url.pathname + url.search, {
      method: request.method, headers, redirect: 'manual', cache: 'no-store'
    }).catch(() => null)
    let response = await load()
    if (isNavigation(request)) {
      // Retry a failed page once. Retrying every asset would add to an outage.
      for (let retry = 1; !response || response.status >= 500; retry--) {
        response?.body?.cancel().catch(() => {})
        if (!retry) {
          return new Response(request.method === 'HEAD' ? null : unavailable, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' }
          })
        }
        response = await load()
      }
    }
    if (!response) {
      return new Response(request.method === 'HEAD' ? null : 'Could not reach the launcher files', {
        status: 502, headers: { 'Cache-Control': 'no-store' }
      })
    }
    // Only translate the directory slash redirect. A Pages custom domain
    // would redirect back to the launcher and create a loop.
    const location = response.headers.get('Location')
    if (location) {
      const directory = url.pathname + '/' + url.search
      if (location === origin + directory) return Response.redirect(site + directory, 308)
      return new Response('Unexpected Pages redirect', { status: 502 })
    }
    return response
  }
}
