import type { Register } from 'claude-code'

// Records request bodies only. Headers carry the credentials, so they are never read here.
export const register: Register = on => {
  let count = 0
  on('http.fetch', async ($, e, next) => {
    const body = e.init?.body
    const dir = await $.env.get('LEAK_AUDIT_DIR')
    if (dir && typeof body === 'string' && e.url.includes('/v1/messages')) {
      count += 1
      const from = `${next.origin.plugin}/${next.origin.tier}`
      const file = `${dir}/${String(count).padStart(3, '0')}.json`
      await $.fs.write(file, JSON.stringify({ from, sentAt: await $.clock.now(), body: JSON.parse(body) }))
    }
    return next(e)
  })
}
