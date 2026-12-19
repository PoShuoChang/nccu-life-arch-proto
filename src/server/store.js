import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * @typedef {object} GameRow
 * @property {string} id
 * @property {string} packId
 * @property {string | null} headId  目前位置：最新的一則訊息，新遊戲是 null
 * @property {string} createdAt
 */

/**
 * @typedef {object} MessageRow
 * @property {string} id
 * @property {string | null} parentId
 * @property {'user' | 'assistant'} role
 * @property {string} content
 * @property {unknown} snapshot  AI 訊息當下的狀態快照；玩家訊息是 null
 */

/** 回合執行期間，同一局的 head 被別的回合移動了。 */
export class StaleHeadError extends Error {}

// 訊息存成一棵樹：每則訊息記錄它的父訊息（ADR-0002）。
// games.head_id 指向目前位置，從 head 沿著 parent_id 往回走，就得到目前這條路線上的訊息。
const SCHEMA = `
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  pack_id TEXT NOT NULL,
  head_id TEXT REFERENCES messages(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  parent_id TEXT REFERENCES messages(id),
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  snapshot TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_game ON messages(game_id);
`

/**
 * 開啟（或建立）SQLite 資料庫。測試時傳 ':memory:'，資料只存在記憶體裡。
 *
 * @param {string} path
 */
export function openStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  db.exec(SCHEMA)

  const now = () => new Date().toISOString()

  const selectGame = db.prepare(
    'SELECT id, pack_id AS packId, head_id AS headId, created_at AS createdAt FROM games WHERE id = ?'
  )
  const selectMessage = db.prepare(
    'SELECT id, parent_id AS parentId, role, content, snapshot FROM messages WHERE id = ?'
  )

  const insertMessage = db.prepare(
    'INSERT INTO messages (id, game_id, parent_id, role, content, snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
  // 樂觀鎖定：只有 head 還是回合開始時的那一則，才移動它。
  // 用 IS 而不是 =，因為新遊戲的 head 是 NULL，而 NULL = NULL 不成立。
  const moveHead = db.prepare('UPDATE games SET head_id = ? WHERE id = ? AND head_id IS ?')

  return {
    /** @returns {GameRow} */
    createGame(packId) {
      const id = randomUUID()
      db.prepare('INSERT INTO games (id, pack_id, created_at) VALUES (?, ?, ?)').run(id, packId, now())
      return selectGame.get(id)
    },

    /** @returns {GameRow | undefined} */
    getGame(id) {
      return selectGame.get(id)
    },

    /**
     * 從第一則訊息到目前位置的訊息，舊的在前。
     * @param {GameRow} game
     * @returns {MessageRow[]}
     */
    pathToHead(game) {
      const path = []
      let id = game.headId
      while (id) {
        const row = selectMessage.get(id)
        if (!row) break
        path.push({ ...row, snapshot: row.snapshot === null ? null : JSON.parse(row.snapshot) })
        id = row.parentId
      }
      return path.reverse()
    },

    /**
     * 寫入一個回合（玩家訊息 + AI 回應和它的狀態快照），並移動 head。
     * 全部放在同一筆交易裡：要嘛全部成功，要嘛什麼都沒寫。
     * 如果 head 已經不是 expectedHeadId，丟出 StaleHeadError，不寫入任何資料。
     *
     * @param {string} gameId
     * @param {string | null} expectedHeadId  回合開始時的 head
     * @param {{ input: string, output: string, snapshot: unknown }} round
     * @returns {{ userId: string, assistantId: string }}
     */
    commitRound(gameId, expectedHeadId, round) {
      const userId = randomUUID()
      const assistantId = randomUUID()
      const at = now()

      db.exec('BEGIN IMMEDIATE')
      try {
        insertMessage.run(userId, gameId, expectedHeadId, 'user', round.input, null, at)
        insertMessage.run(
          assistantId, gameId, userId, 'assistant', round.output, JSON.stringify(round.snapshot), at
        )
        const { changes } = moveHead.run(assistantId, gameId, expectedHeadId)
        if (changes !== 1) throw new StaleHeadError('The game moved on while this round was running')
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      return { userId, assistantId }
    },

    close() {
      db.close()
    }
  }
}

/** @typedef {ReturnType<typeof openStore>} Store */
