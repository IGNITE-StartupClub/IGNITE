/**
 * Groups the team portraits on the Community page by team. Free of local imports, so node --test runs it.
 */

/** Group id of the board, which belongs to no team. */
export const BOARD_GROUP = 'board'

/** Team id → portrait numbers (the `NN` of `portrait-NN.jpg`), in the order they appear. */
export type PortraitTeams = Record<string, readonly string[]>

export interface PortraitGroup<T> {
  id: string
  portraits: { number: string; file: T }[]
}

const numberOf = (path: string): string => {
  const match = /portrait-(\d+)\.\w+$/.exec(path)
  if (!match) throw new Error(`Team portrait without a number: ${path}`)
  return match[1]
}

/** The files by portrait number. */
export const byPortraitNumber = <T>(files: Record<string, T>): Map<string, T> =>
  new Map(Object.entries(files).map(([path, file]) => [numberOf(path), file]))

/**
 * Returns one group per team in `order`. Throws when a portrait has no team, has two, or a team names a portrait that
 * does not exist, so a new or removed photo cannot silently vanish from the page. Only a board portrait may also be in
 * one team, the one that board member is responsible for.
 */
export function groupPortraits<T>(files: Record<string, T>, teams: PortraitTeams, order: readonly string[]): PortraitGroup<T>[] {
  const byNumber = byPortraitNumber(files)
  const onBoard = new Set<string>()
  const inTeam = new Set<string>()
  for (const [team, numbers] of Object.entries(teams)) {
    if (!order.includes(team)) throw new Error(`Unknown team for portraits: ${team}`)
    for (const number of numbers) {
      if (!byNumber.has(number)) throw new Error(`No file for portrait ${number} (team ${team})`)
      const seen = team === BOARD_GROUP ? onBoard : inTeam
      if (seen.has(number)) throw new Error(`Portrait ${number} is in two teams`)
      seen.add(number)
    }
  }
  const missing = [...byNumber.keys()].filter((number) => !onBoard.has(number) && !inTeam.has(number)).sort()
  if (missing.length) throw new Error(`Portraits without a team: ${missing.join(', ')}`)
  return order
    .filter((id) => teams[id]?.length)
    .map((id) => ({ id, portraits: teams[id].map((number) => ({ number, file: byNumber.get(number) as T })) }))
}
