/**
 * English texts of the open teams on /en/join. Team names, categories and ids come from openTeams.ts;
 * only the role title, description and intro are translated.
 */
import { openTeams as germanTeams, type OpenTeam } from './openTeams'

type Translation = Pick<OpenTeam, 'title' | 'description' | 'intro'>

const translations: Record<string, Translation> = {
  'ignite-relations': {
    title: 'Relations Team',
    description:
      'Builds contacts with organizations, companies and Advisory Board members. Coordinates partnerships and external relations.',
    intro:
      'We connect IGNITE with startups and companies. We build partnerships, strengthen our alumni network and bring our members together with founders through startup visits and joint projects.',
  },
  'ignite-marketing': {
    title: 'Marketing Team',
    description:
      'Creates visibility through social media, the website and a physical presence on campus. Produces content and promotional material.',
    intro:
      'From TikTok and Instagram to event coverage, we take care of everything that brings IGNITE to life for the outside world. We plan content together, try out new formats and give you plenty of freedom for your own ideas.',
  },
  'ignite-hr': {
    title: 'People Team',
    description:
      'Organizes recruiting, introductory conversations and team building. Point of contact for internal topics and meetings.',
    intro:
      'When you apply, we are your first point of contact and guide you through the application process. We care about everyone feeling at home in the team. That is why we regularly organize team building events and always have an open ear.',
  },
  'ignite-finance-legal': {
    title: 'Finance & Legal Team',
    description:
      'Takes care of the association setup, bookkeeping, budgeting and sponsorships. Manages legal and financial matters.',
    intro:
      'No finance, no event: we plan budgets, handle the accounting and bring sponsors on board. Legal takes care of founding the association, contracts and statutes. With us you take on responsibility and have plenty of room to shape things.',
  },
  'ignite-infrastructure': {
    title: 'Process & Tools Team',
    description:
      'Selects tools, manages accounts and improves internal workflows. Makes sure the team collaborates efficiently.',
    intro:
      'We make sure everything runs smoothly, from the tech for the Weekly and our communication channels to the website. We keep refining our processes so that others can focus on their planning.',
  },
}

export const openTeams: readonly OpenTeam[] = germanTeams.map((team) => {
  const translation = translations[team.id]
  if (!translation) throw new Error(`Missing English translation for open team "${team.id}"`)
  return { ...team, ...translation }
})
