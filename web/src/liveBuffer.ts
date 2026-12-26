import { collab, getSyncedVersion, receiveUpdates, sendableUpdates } from '@codemirror/collab'
import { ChangeSet, EditorState, Text, type ChangeDesc, type Transaction } from '@codemirror/state'

export type LivePeer = {
  client: string
  name: string
  revision: number
  anchor: number
  head: number
}
export type LiveReply = {
  revision: number
  document?: string
  updates: { clientID: string; changes: unknown }[]
  peers: LivePeer[]
}
export type Recovery = {
  client: string
  revision: number
  base: string
  updates: unknown[]
}

// Positions use JavaScript/CodeMirror UTF-16 units. A shared prefix that
// ends halfway through two different emoji must be shortened by one unit.
export function difference(before: string, after: string) {
  let start = 0,
    end = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  const low = (v: number) => v >= 0xdc00 && v <= 0xdfff
  if (start > 0 && low(before.charCodeAt(start))) start--
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - end - 1] === after[after.length - end - 1]
  )
    end++
  if (end > 0 && low(before.charCodeAt(before.length - end))) end--
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) }
}

export class LiveBuffer {
  state: EditorState
  readonly client: string
  private confirmed: Text

  constructor(client: string, revision: number, document: string, updates: unknown[] = []) {
    this.client = client
    this.state = EditorState.create({
      doc: document,
      extensions: collab({ clientID: client, startVersion: revision }),
    })
    this.confirmed = this.state.doc
    for (const raw of updates) {
      const changes = ChangeSet.fromJSON(raw)
      if (!changes.empty) this.state = this.state.update({ changes }).state
    }
  }

  get revision() {
    return getSyncedVersion(this.state)
  }
  get pending() {
    return sendableUpdates(this.state).length > 0
  }

  batch() {
    const all = sendableUpdates(this.state)
    const result: unknown[] = []
    let total = 0
    for (const entry of all.slice(0, 32)) {
      const json = entry.changes.toJSON()
      total += JSON.stringify(json).length
      if (result.length && total > 1024 * 1024) break
      result.push(json)
    }
    return result
  }

  // Save only when there are unacknowledged local edits. After an interrupted
  // POST the authority may already have recorded a prefix of this queue.
  recover(client: string): Recovery {
    return {
      client,
      revision: this.revision,
      base: this.confirmed.toString(),
      updates: sendableUpdates(this.state).map((u) => u.changes.toJSON()),
    }
  }

  receive(raw: LiveReply['updates']): Transaction {
    let confirmed = this.confirmed
    const local = sendableUpdates(this.state)
    const checkMapped = local.length > 0 && raw.some((u) => u.clientID === this.client)
    let own = 0
    let over: ChangeDesc | undefined
    const updates = raw.map((u) => {
      const changes = ChangeSet.fromJSON(u.changes)
      // A reply may include remote changes before our first acknowledgement.
      // Compare the mapped prefix exactly so a tab cloned from sessionStorage
      // can never acknowledge an unrelated pending edit by client id alone.
      let clientID = u.clientID
      if (clientID === this.client) {
        const pending = local[own]?.changes
        const expected = pending && over ? pending.map(over) : pending
        if (expected && JSON.stringify(expected.toJSON()) === JSON.stringify(changes.toJSON())) {
          if (over) over = over.mapDesc(pending, true)
          own++
        } else {
          clientID = 'other'
        }
      }
      if (checkMapped && clientID !== this.client && own < local.length) {
        over = over ? over.composeDesc(changes) : changes
      }
      confirmed = changes.apply(confirmed)
      return { clientID, changes }
    })
    const tx = receiveUpdates(this.state, updates)
    this.state = tx.state
    this.confirmed = confirmed
    return tx
  }
}
