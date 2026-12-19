import { describe, expect, it } from 'vitest'
import { makeTestApp } from '../helpers.js'

describe('GET /api/packs', () => {
  it('列出劇本包，壞掉的劇本包會被略過', async () => {
    const { app } = makeTestApp({ packs: { broken: { 'pack.yaml': 'name: [' } } })
    expect(await (await app.request('/api/packs')).json()).toEqual([
      { id: 'demo', name: 'Demo', hasGame: false },
      { id: 'quest', name: 'Quest', hasGame: true }
    ])
  })
})

describe('GET /api/packs/:id', () => {
  it('只回傳公開資訊：建角欄位、可見變量、階段、類別', async () => {
    const { app } = makeTestApp()
    const res = await app.request('/api/packs/quest')
    const body = await res.json()
    expect(body).toEqual({
      id: 'quest',
      name: 'Quest',
      hasGame: true,
      character: {
        name: { type: 'string', label: '名字', maxLength: 10, visible: true },
        class: { type: 'enum', label: '職業', options: ['knight', 'mage'], default: 'knight', visible: true }
      },
      variables: { hp: { label: '生命', min: 0, max: 20 }, gold: { label: '金幣', min: 0, max: 100 } },
      stages: [{ id: 's1', label: '第一章', eventsBefore: 2 }, { id: 's2', label: '第二章', eventsBefore: 1 }],
      categories: [{ id: 'fight', label: '戰鬥', icon: '/api/packs/quest/assets/icons/fight.svg' }]
    })
    const text = JSON.stringify(body)
    for (const secret of ['You narrate', 'You settle', '森林的狼', '狼群', '寫一個好結局']) expect(text).not.toContain(secret)
  })

  it('不存在的劇本包回 404', async () => {
    const { app } = makeTestApp()
    expect((await app.request('/api/packs/nope')).status).toBe(404)
  })
})

describe('GET /api/packs/:id/assets/*', () => {
  it('提供 assets/ 裡的圖示，其他檔案一律 404', async () => {
    const { app } = makeTestApp()
    const res = await app.request('/api/packs/quest/assets/icons/fight.svg')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/svg+xml')
    expect((await app.request('/api/packs/quest/assets/../system.md')).status).toBe(404)
    expect((await app.request('/api/packs/quest/assets/%2E%2E/pack.yaml')).status).toBe(404)
    expect((await app.request('/api/packs/quest/assets/missing.svg')).status).toBe(404)
  })
})
