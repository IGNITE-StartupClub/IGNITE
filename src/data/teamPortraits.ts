import type { PortraitTeams } from '../lib/teamPortraits'

/**
 * Team of each portrait in src/assets/photos/team, by file number, teamleads first. Team ids as in openTeams, plus
 * `board`. Everyone shows once, so board members stand only under `board`.
 * The page shows names only with consent, so this file names no one.
 */
export const portraitTeams: PortraitTeams = {
  board: ['03', '05', '27'],
  'ignite-relations': ['09', '14', '10', '20', '13', '01', '02', '29'],
  'ignite-marketing': ['11', '21', '07', '16', '19', '24'],
  'ignite-hr': ['15', '12', '08'],
  'ignite-finance-legal': ['18', '06', '22', '04', '23', '26'],
  'ignite-infrastructure': ['17', '25', '28'],
}

/** Portraits of the teamleads, named as such below their photo. They also come first in their team above. */
export const leadPortraits: readonly string[] = ['09', '11', '15', '12', '18', '06', '17']
