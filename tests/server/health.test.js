import { describe, it, expect } from 'vitest'
import { makeTestApp } from '../helpers.js'

const { app } = makeTestApp()

describe('API routes', () => {
  it('returns 200 and the health status for GET /api/health', async () => {
    const res = await app.request('/api/health')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      status: 'ok',
      message: 'Hono is running',
    })
  })

  it('returns 404 for GET /api/nope', async () => {
    const res = await app.request('/api/nope')

    expect(res.status).toBe(404)
  })
})
