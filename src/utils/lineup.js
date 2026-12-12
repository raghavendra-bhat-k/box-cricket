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
