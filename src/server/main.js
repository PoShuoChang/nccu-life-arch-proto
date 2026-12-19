import { Hono } from 'hono'
import { serve } from '@hono/node-server'

const app = new Hono()

app.get('/api/health', (c) => {
  return c.json({
    status: 'ok',
    message: 'Hono is running'
  })
})

serve({
  fetch: app.fetch,
  hostname: '127.0.0.1',
  port: 3000
})

console.log('Backend: http://127.0.0.1:3000')