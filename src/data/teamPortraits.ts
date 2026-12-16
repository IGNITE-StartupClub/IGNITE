import type { PortraitTeams } from '../lib/teamPortraits'

/**
 * Team of each portrait in src/assets/photos/team, by file number, teamleads first. Team ids as in openTeams, plus
 * `board`. Board members also open the team they are responsible for, so they show twice. The page shows no names, so this file names none either.
 */
export const portraitTeams: PortraitTeams = {
  board: ['03', '05', '27'],
  'ignite-relations': ['03', '09', '14', '10', '20', '13', '01', '02', '29'],
  'ignite-marketing': ['11', '21', '07', '16', '19', '24'],
  'ignite-hr': ['27', '15', '12', '08'],
  'ignite-finance-legal': ['18', '06', '22', '04', '23', '26'],
  'ignite-infrastructure': ['05', '17', '25', '28'],
}
