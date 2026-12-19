import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * @typedef {object} GameRow
 * @property {string} id
 * @property {string} packId
 * @property {string | null} headId  目前位置：最新的一則訊息，新遊戲是 null
 * @property {Record<string, unknown> | null} character  建立遊戲時的角色資料，之後不能修改
 * @property {string | null} endedAt  出現結局的時間
 * @property {string} createdAt
 */

/**
 * @typedef {object} MessageRow
 * @property {string} id
 * @property {string | null} parentId
 * @property {'user' | 'assistant'} role
 * @property {string} content
 * @property {boolean} hidden  不顯示給玩家（開局回合由程式產生的玩家訊息）
 * @property {any} snapshot  AI 訊息當下的狀態快照；玩家訊息是 null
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

// 舊的資料庫缺少的欄位：CREATE TABLE IF NOT EXISTS 不會補上，所以另外加。
const COLUMNS = [
  ['games', 'character', 'TEXT'],
  ['games', 'ended_at', 'TEXT'],
  ['messages', 'hidden', 'INTEGER NOT NULL DEFAULT 0']
]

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
  for (const [table, column, type] of COLUMNS) {
    const exists = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)
    if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  }

  const now = () => new Date().toISOString()

  const GAME_COLUMNS =
    'id, pack_id AS packId, head_id AS headId, character, ended_at AS endedAt, created_at AS createdAt'
  const selectGame = db.prepare(`SELECT ${GAME_COLUMNS} FROM games WHERE id = ?`)
  const toGame = (row) => row && { ...row, character: row.character ? JSON.parse(row.character) : null }
  const selectMessage = db.prepare(
    'SELECT id, game_id AS gameId, parent_id AS parentId, role, content, hidden, snapshot FROM messages WHERE id = ?'
  )
  const toMessage = (row) =>
    row && { ...row, hidden: row.hidden === 1, snapshot: row.snapshot === null ? null : JSON.parse(row.snapshot) }

  const insertMessage = db.prepare(
    'INSERT INTO messages (id, game_id, parent_id, role, content, hidden, snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  )
  // 樂觀鎖定：只有 head 還是回合開始時的那一則，才移動它。
  // 用 IS 而不是 =，因為新遊戲的 head 是 NULL，而 NULL = NULL 不成立。
  const moveHead = db.prepare('UPDATE games SET head_id = ? WHERE id = ? AND head_id IS ?')

  return {
    /**
     * @param {string} packId
     * @param {Record<string, unknown> | null} [character]
     * @returns {GameRow}
     */
    createGame(packId, character = null) {
      const id = randomUUID()
      db.prepare('INSERT INTO games (id, pack_id, character, created_at) VALUES (?, ?, ?, ?)').run(
        id, packId, character ? JSON.stringify(character) : null, now()
      )
      return toGame(selectGame.get(id))
    },

    /** @returns {GameRow | undefined} */
    getGame(id) {
      return toGame(selectGame.get(id))
    },

    /**
     * 所有遊戲，最近有動靜的在前。headSnapshot 是目前位置的快照（給清單顯示階段用）。
     * @returns {(GameRow & { updatedAt: string, headSnapshot: any })[]}
     */
    listGames() {
      return db
        .prepare(
          `SELECT g.id, g.pack_id AS packId, g.head_id AS headId, g.character, g.ended_at AS endedAt,
                  g.created_at AS createdAt, COALESCE(m.created_at, g.created_at) AS updatedAt, m.snapshot AS headSnapshot
           FROM games g LEFT JOIN messages m ON m.id = g.head_id
           ORDER BY updatedAt DESC`
        )
        .all()
        .map((row) => ({ ...toGame(row), headSnapshot: row.headSnapshot ? JSON.parse(row.headSnapshot) : null }))
    },

    /**
     * 刪除遊戲和它所有的訊息。遊戲不存在時回傳 false。
     * @param {string} id
     */
    deleteGame(id) {
      db.exec('BEGIN IMMEDIATE')
      try {
        // head_id 參照 messages，要先清掉才能刪訊息。
        db.prepare('UPDATE games SET head_id = NULL WHERE id = ?').run(id)
        db.prepare('DELETE FROM messages WHERE game_id = ?').run(id)
        const { changes } = db.prepare('DELETE FROM games WHERE id = ?').run(id)
        db.exec('COMMIT')
        return changes === 1
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },

    /** @returns {MessageRow & { gameId: string } | undefined} */
    getMessage(id) {
      return toMessage(selectMessage.get(id))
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
        const row = toMessage(selectMessage.get(id))
        if (!row) break
        path.push(row)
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
     * @param {{ input: string, output: string, snapshot: unknown, hidden?: boolean, ended?: boolean }} round
     *   hidden：玩家訊息不顯示給玩家；ended：這回合出現了結局
     * @returns {{ userId: string, assistantId: string }}
     */
    commitRound(gameId, expectedHeadId, round) {
      const userId = randomUUID()
      const assistantId = randomUUID()
      const at = now()

      db.exec('BEGIN IMMEDIATE')
      try {
        insertMessage.run(userId, gameId, expectedHeadId, 'user', round.input, round.hidden ? 1 : 0, null, at)
        insertMessage.run(
          assistantId, gameId, userId, 'assistant', round.output, 0, JSON.stringify(round.snapshot), at
        )
        const { changes } = moveHead.run(assistantId, gameId, expectedHeadId)
        if (changes !== 1) throw new StaleHeadError('The game moved on while this round was running')
        if (round.ended) db.prepare('UPDATE games SET ended_at = ? WHERE id = ?').run(at, gameId)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      return { userId, assistantId }
    },

    /**
     * 把一則待結算的 AI 訊息改成已結算（ADR-0002 唯一允許的快照變更）。
     * 只有這則訊息還是 head、而且還是 pending 時才會寫入；否則回傳 false。
     *
     * @param {string} gameId
     * @param {string} messageId
     * @param {unknown} snapshot  settlement 必須是 'settled'
     */
    settleMessage(gameId, messageId, snapshot) {
      const { changes } = db
        .prepare(
          `UPDATE messages SET snapshot = ?
           WHERE id = ? AND game_id = ? AND json_extract(snapshot, '$.settlement') = 'pending'
             AND id = (SELECT head_id FROM games WHERE id = ?)`
        )
        .run(JSON.stringify(snapshot), messageId, gameId, gameId)
      return changes === 1
    },

    close() {
      db.close()
    }
  }
}

/** @typedef {ReturnType<typeof openStore>} Store */
