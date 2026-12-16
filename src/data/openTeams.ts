/**
 * Open teams presented on /mitmachen and, with their portraits, on the Community page (/subscribe).
 * (Team members live elsewhere; this file describes the teams themselves.)
 */
export interface OpenTeam {
  id: string
  category: 'intern' | 'extern'
  /** Official team name, also used for the logo file name in /public/team-logos. */
  team: string
  /** Short role title. */
  title: string
  description: string
  /** The team in its own words, two to three sentences next to its portraits on the Community page. Names no one. */
  intro: string
}

/** Team id → name without the "IGNITE" prefix, for the members area, where the club goes without saying. */
export const teamNames = (teams: readonly OpenTeam[]): Record<string, string> =>
  Object.fromEntries(teams.map(({ id, team }) => [id, team.replace(/^IGNITE /, '')]))

export const openTeams: readonly OpenTeam[] = [
  {
    id: 'ignite-relations',
    category: 'extern',
    team: 'IGNITE Relations & Cooperations',
    title: 'Relations Team',
    description:
      'Baut Kontakte zu Organisationen, Unternehmen und Mitgliedern des Advisory Boards auf. Koordiniert Partnerschaften und externe Beziehungen.',
    intro:
      'Wir bringen IGNITE mit der Startup- und Unternehmenswelt zusammen. Wir bauen Partnerschaften auf, stärken unser Alumni-Netzwerk und bringen unsere Mitglieder bei Startup-Visits und gemeinsamen Projekten mit Gründern in Kontakt.',
  },
  {
    id: 'ignite-marketing',
    category: 'extern',
    team: 'IGNITE Marketing',
    title: 'Marketing Team',
    description:
      'Sorgt für Sichtbarkeit durch Social Media, Website und physische Präsenz an der Uni. Erstellt Content und Werbematerial.',
    intro:
      'Von TikTok über Instagram bis zur Eventdokumentation kümmern wir uns um alles, was IGNITE nach außen lebendig macht. Wir planen Content gemeinsam, probieren neue Formate aus und lassen dir viel Freiheit für eigene Ideen.',
  },
  {
    id: 'ignite-hr',
    category: 'intern',
    team: 'IGNITE Human Resources',
    title: 'People Team',
    description:
      'Organisiert Recruiting, Kennenlerngespräche und Teambuilding. Ansprechpartner für interne Themen und Meetings.',
    intro:
      'Wenn du dich bei uns bewirbst, sind wir deine ersten Ansprechpartner und begleiten dich durch den Bewerbungsprozess. Uns liegt am Herzen, dass sich alle im Team wohlfühlen. Deshalb organisieren wir regelmäßig Teambuilding-Events und haben jederzeit ein offenes Ohr.',
  },
  {
    id: 'ignite-finance-legal',
    category: 'intern',
    team: 'IGNITE Finance & Legal',
    title: 'Finance & Legal Team',
    description:
      'Kümmert sich um Vereinsgründung, Buchhaltung, Budgetierung und Sponsorings. Verwaltet rechtliche und finanzielle Angelegenheiten.',
    intro:
      'Ohne Finance kein Event: Wir planen Budgets, rechnen ab und holen Sponsoren an Bord. Legal kümmert sich um Vereinsgründung, Verträge und Satzung. Bei uns übernimmst du Verantwortung und kannst viel mitgestalten.',
  },
  {
    id: 'ignite-infrastructure',
    category: 'intern',
    team: 'IGNITE Infrastructure',
    title: 'Process & Tools Team',
    description:
      'Wählt Tools aus, verwaltet Accounts und optimiert interne Arbeitsabläufe. Sorgt für effiziente Zusammenarbeit im Team.',
    intro:
      'Wir sorgen dafür, dass alles einwandfrei funktioniert, von der Technik fürs Weekly über die Kommunikationskanäle bis zur Website. Dabei tüfteln wir an Abläufen, damit sich andere auf ihre Planung konzentrieren können.',
  },
]
