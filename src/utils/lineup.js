import { restoreStateFromBalls, calculateScore } from './scoring'

// Balls reference batsmen by their position in the batting team's `players` list,
// so editing that list mid-match (removing or reordering players) must remap the
// indices stored on already-recorded balls. Otherwise every recorded run silently
// moves to whichever player now occupies the old slot.

export const BATTING_INDEX_FIELDS = ['batsmanIndex', 'outBatsmanIndex', 'newBatsmanIndex']

// Returns [{ id, changes }] for balls whose batting indices change under mapIndex.
export function remapBattingIndices(balls, mapIndex) {
  const updates = []
  for (const ball of balls) {
    const changes = {}
    for (const field of BATTING_INDEX_FIELDS) {
      const value = ball[field]
      if (value == null) continue
      const next = mapIndex(value)
      if (next !== value) changes[field] = next
    }
    if (Object.keys(changes).length > 0) updates.push({ id: ball.id, changes })
  }
  return updates
}

// order[newPosition] = oldIndex (the lineup after a drag-reorder). Indices beyond the
// list (unnamed slots) are unchanged.
export function reorderIndexMap(order) {
  const map = new Map(order.map((oldIndex, newPosition) => [oldIndex, newPosition]))
  return index => (map.has(index) ? map.get(index) : index)
}

export function isIdentityOrder(order) {
  return order.every((oldIndex, newPosition) => oldIndex === newPosition)
}

// Removing the player at `removed` shifts every later index down by one.
export function removalIndexMap(removed) {
  return index => (index > removed ? index - 1 : index)
}

// Every batting index referenced by the balls — i.e. players who have batted.
export function battingIndicesUsed(balls) {
  const used = new Set()
  for (const ball of balls) {
    for (const field of BATTING_INDEX_FIELDS) {
      if (ball[field] != null) used.add(ball[field])
    }
  }
  return used
}

// --- Editing a recorded ball into (or out of) a wicket ---

function splitAt(balls, ballId) {
  const i = balls.findIndex(b => b.id === ballId)
  return { before: balls.slice(0, i), ball: balls[i], after: balls.slice(i + 1) }
}

// Who was at the crease for a given ball. The ball's recorded batsmanIndex is the
// striker; the non-striker comes from replaying the balls before it from the openers.
export function creaseAtBall(balls, ballId, initial = {}) {
  const { before, ball } = splitAt(balls, ballId)
  const pos = restoreStateFromBalls(before, initial)
  const bi = ball?.batsmanIndex
  if (bi == null || bi === pos.striker) return { striker: pos.striker, nonStriker: pos.nonStriker }
  if (bi === pos.nonStriker) return { striker: bi, nonStriker: pos.striker }
  return { striker: bi, nonStriker: pos.nonStriker }
}

// Batsmen who could come in after `outIdx` is dismissed on this ball: not already out,
// not at the crease, and not someone who only comes in later in the innings.
export function incomingBatsmanOptions(balls, ballId, outIdx, teamSize, initial = {}) {
  const { before, after } = splitAt(balls, ballId)
  const crease = creaseAtBall(balls, ballId, initial)
  const out = new Set(
    Object.entries(calculateScore(before).batsmen)
      .filter(([, b]) => b.howOut && b.howOut !== 'not out')
      .map(([i]) => Number(i))
  )
  out.add(outIdx)
  const later = battingIndicesUsed(after)
  later.delete(outIdx)
  const candidates = []
  for (let i = 0; i < teamSize; i++) {
    if (!out.has(i) && i !== crease.striker && i !== crease.nonStriker && !later.has(i)) candidates.push(i)
  }
  return { crease, candidates, defaultIndex: candidates[0] ?? null }
}

// Updates for the balls after `ballId` so a batsman index `from` reads as `to`
// (e.g. the batsman dismissed by an edit can't have faced the later balls).
export function replaceInLaterBalls(balls, ballId, from, to) {
  if (from == null || to == null || from === to) return []
  const { after } = splitAt(balls, ballId)
  return remapBattingIndices(after, i => (i === from ? to : i))
}
