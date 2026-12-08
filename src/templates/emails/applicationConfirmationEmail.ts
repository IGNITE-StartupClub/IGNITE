// Application Confirmation Email Template
// Sent to the applicant after they submit a team application. Uses the members area layout, because it is the club's
// newer mail design and applicants are on their way in.

import { escapeHtml } from './escapeHtml';
import { WHATSAPP_INVITE_URL } from './links';
import { button, renderMemberEmail, signOff, stepCards, text, type Signer } from './memberLayout';

// The HR teamleads run the introductory conversations, so applicants see who will contact them. The photo ids are
// their uploads in member_photos (as of 2026-12-08); a later upload keeps these ids working (formerIds).
const SIGNERS: Signer[] = [
  { name: 'Freya Groß', photoId: 'WpVusUVNUQXuAS9XmX84GmKzKfDeuMOKnNSfnxbiWAE' },
  { name: 'Emma Siemer', photoId: 'bJOUtCOFCVIXzQ2jIWf9yGRFeRzM9_HN4NZ7D5NfsbY' },
];

export function getApplicationConfirmationSubject(): string {
  return 'Danke für deine Bewerbung – IGNITE Startup Club';
}

export function getApplicationConfirmationEmailHTML(name: string): string {
  return renderMemberEmail({
    title: 'Danke für deine Bewerbung',
    preheader: 'Deine Bewerbung ist angekommen. So geht es weiter.',
    section: 'Bewerbung',
    lead: 'Schön, dass du bei IGNITE mitmachen willst.',
    contentHtml: [
      text(`Hallo${name ? ` ${escapeHtml(name)}` : ''},`),
      text('deine Bewerbung ist bei uns angekommen. So geht es weiter:'),
      stepCards([
        'Wir sehen uns deine Bewerbung an und melden uns so schnell wie möglich bei dir.',
        'In einem kurzen Kennenlerngespräch finden wir gemeinsam das Team, das zu dir passt.',
        'Dort setzt du ein erstes Einstiegsprojekt um und bist damit offiziell Teil von IGNITE.',
      ]),
      text('Bis dahin kannst du schon unserer WhatsApp-Community beitreten. Dort erfährst du von Events und Neuigkeiten.'),
      button('WhatsApp-Community beitreten', WHATSAPP_INVITE_URL),
      signOff('Bis bald', SIGNERS, 'HR-Team · IGNITE Startup Club'),
    ].join(''),
  });
}
