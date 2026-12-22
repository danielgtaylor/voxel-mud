// Cloudflare terminates HTTPS for the launcher. GitHub Actions publishes
// the files to the default Pages URL, which has its own valid certificate.
const origin = 'https://danielgtaylor.github.io/voxel-mud'
const site = 'https://voxelmud.com'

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
    const response = await fetch(origin + url.pathname + url.search, {
      method: request.method, headers, redirect: 'manual', cache: 'no-store'
    })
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
