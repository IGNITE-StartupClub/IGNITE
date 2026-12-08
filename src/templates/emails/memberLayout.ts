// Layout of the members area mails (code and invitation) and the application confirmation, design "A2" from Claude Design: a white card with a thin
// border and a soft shadow on white, a purple header bar with the badge, a short footer below the card.
// Table based and inline styled like layout.ts. Outlook for Windows ignores border-radius and box-shadow and shows a
// plain bordered card, which is fine. Callers pass already escaped HTML.

import { escapeHtml } from './escapeHtml';
import { INSTAGRAM_URL, LINKEDIN_URL } from './links';
import { globalConfig } from '../../data/staticContent';
import { BADGE_PATH, LIVE_ORIGIN, isPhotoId, photoPath } from '../../lib/emailSignature';

const PURPLE = '#311763';
const PANEL = '#f7f5fb';
const FONT = "Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";

export const text = (html: string): string =>
  `<p style="margin: 12px 0 0 0; font: 400 15px/1.6 ${FONT}; color: #4a4754;">${html}</p>`;

export const steps = (itemsHtml: string[]): string =>
  `<ol style="margin: 20px 0 0 0; padding-left: 20px; font: 400 15px/1.6 ${FONT}; color: #16141c;">${itemsHtml
    .map((item) => `<li style="padding-left: 6px; margin-bottom: 8px;">${item}</li>`)
    .join('')}</ol>`;

export const codeBox = (code: string): string => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top: 28px;">
    <tr>
      <td bgcolor="#fafafb" style="background-color: #fafafb; border: 1px solid #e4e4e8; border-radius: 6px; padding: 22px 24px; font: 600 34px/1 ${FONT}; letter-spacing: 0.22em; color: ${PURPLE};">${escapeHtml(code)}</td>
    </tr>
  </table>`;

export const button = (label: string, url: string): string => `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top: 28px;">
    <tr>
      <td bgcolor="${PURPLE}" style="border-radius: 6px; background-color: ${PURPLE};">
        <a href="${escapeHtml(url)}" style="display: inline-block; padding: 12px 22px; font: 600 15px/20px ${FONT}; color: #ffffff; text-decoration: none;">${escapeHtml(label)}</a>
      </td>
    </tr>
  </table>`;

export const finePrint = (html: string): string =>
  `<p style="margin: 12px 0 0 0; font: 400 13px/1.5 ${FONT}; color: #6e6b78;">${html}</p>`;

export const closingNote = (html: string): string =>
  `<p style="margin: 36px 0 0 0; padding-top: 20px; border-top: 1px solid #ededf0; font: 400 13px/1.55 ${FONT}; color: #6e6b78;">${html}</p>`;

// Steps as numbered circles on a soft panel. A table, because mail clients style <ol> numbers inconsistently.
export const stepCards = (itemsHtml: string[]): string => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top: 24px;">
    <tr>
      <td bgcolor="${PANEL}" style="background-color: ${PANEL}; border-radius: 8px; padding: 8px 20px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${itemsHtml
          .map(
            (item, index) => `
          <tr>
            <td width="28" valign="top" style="padding: 14px 0; ${index ? 'border-top: 1px solid #ebe6f4;' : ''}">
              <div style="width: 28px; height: 28px; border-radius: 14px; background-color: ${PURPLE}; font: 600 13px/28px ${FONT}; color: #ffffff; text-align: center;">${index + 1}</div>
            </td>
            <td valign="top" style="padding: 18px 0 14px 14px; font: 400 15px/1.5 ${FONT}; color: #16141c; ${index ? 'border-top: 1px solid #ebe6f4;' : ''}">${item}</td>
          </tr>`,
          )
          .join('')}
        </table>
      </td>
    </tr>
  </table>`;

export interface Signer {
  name: string;
  /** Id of the member's uploaded photo, served publicly like in their mail signature. */
  photoId: string;
}

// Greeting, then the photo of each person who signs, their names and team, as the close of a personal mail.
// Photos are already cut round (PhotoCropper); border-radius only helps the clients that keep it. min-width and
// height:auto keep them round where Outlook for iOS forces max-width, as in the signature.
export const signOff = (greeting: string, signers: Signer[], team: string): string => {
  const invalid = signers.find(({ photoId }) => !isPhotoId(photoId));
  if (invalid) throw new Error(`Invalid photo id for ${invalid.name}`);
  return `
  <p style="margin: 36px 0 16px 0; font: 400 15px/1.6 ${FONT}; color: #4a4754;">${escapeHtml(greeting)}</p>
  <table role="presentation" cellpadding="0" cellspacing="0" border="0">
    <tr>
      ${signers
        .map(
          ({ name, photoId }) =>
            `<td width="52" style="width: 52px; min-width: 52px; padding-right: 6px;"><img src="${LIVE_ORIGIN}${photoPath(photoId)}" width="52" height="52" alt="${escapeHtml(name)}" style="display: block; width: 52px; min-width: 52px; max-width: none; height: auto; border-radius: 26px; border: 0;" /></td>`,
        )
        .join('')}
      <td style="padding-left: 8px;">
        <div style="font: 600 15px/1.4 ${FONT}; color: #16141c;">${signers.map(({ name }) => escapeHtml(name)).join(' &amp; ')}</div>
        <div style="font: 400 13px/1.4 ${FONT}; color: #6e6b78;">${escapeHtml(team)}</div>
      </td>
    </tr>
  </table>`;
};

const footerLink = (label: string, url: string): string =>
  `<a href="${escapeHtml(url)}" style="color: ${PURPLE}; text-decoration: none;">${escapeHtml(label)}</a>`;

interface MemberEmailOptions {
  title: string;
  preheader: string;
  contentHtml: string;
  /** Label next to the badge in the header. */
  section?: string;
  /** With a lead, title and lead move into a tall header that fades from the purple into the brand pink. */
  lead?: string;
}

export function renderMemberEmail({ title, preheader, contentHtml, section = 'Mitgliederbereich', lead }: MemberEmailOptions): string {
  const links = [
    footerLink('Website', LIVE_ORIGIN),
    footerLink('Instagram', INSTAGRAM_URL),
    footerLink('LinkedIn', LINKEDIN_URL),
  ].join('&nbsp;&nbsp;&nbsp;');

  // The gradient starts below the badge row, because the badge has the header's purple as its background. Clients
  // without gradients (Outlook for Windows) show the plain purple from bgcolor.
  const headerStyle = lead
    ? `background-color: ${PURPLE}; background-image: linear-gradient(180deg, ${PURPLE} 0%, ${PURPLE} 28%, #4c1f73 62%, #8c3974 100%); border-radius: 9px 9px 0 0; padding: 22px 40px 40px 40px;`
    : `background-color: ${PURPLE}; border-radius: 9px 9px 0 0; padding: 22px 40px;`;
  const hero = lead
    ? `<h1 style="margin: 36px 0 0 0; font: 700 30px/1.2 ${FONT}; letter-spacing: -0.02em; color: #ffffff;">${escapeHtml(title)}</h1>
                      <p style="margin: 10px 0 0 0; font: 400 16px/1.5 ${FONT}; color: #e4dcf5;">${escapeHtml(lead)}</p>`
    : '';
  const heading = lead
    ? ''
    : `<h1 style="margin: 0; font: 600 24px/1.3 ${FONT}; letter-spacing: -0.01em; color: #16141c;">${escapeHtml(title)}</h1>`;
  return `<!DOCTYPE html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <title>${escapeHtml(title)}</title>
    <style>
      /* Phones: less padding leaves room for the signature next to its photo. Clients without media queries keep 40px. */
      @media (max-width: 480px) {
        .member-pad { padding-left: 20px !important; padding-right: 20px !important; }
      }
    </style>
  </head>
  <body style="margin: 0; padding: 0; background-color: #ffffff;">
    <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; font-size: 1px; line-height: 1px;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color: #ffffff;">
      <tr>
        <td align="center" style="padding: 32px 12px;">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width: 100%; max-width: 600px;">
            <tr>
              <td bgcolor="#ffffff" style="background-color: #ffffff; border: 1px solid #e6e4ec; border-radius: 10px; box-shadow: 0 1px 2px rgba(22, 20, 28, 0.06), 0 12px 32px rgba(49, 23, 99, 0.10);">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td class="member-pad" bgcolor="${PURPLE}" style="${headerStyle}">
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td><a href="${LIVE_ORIGIN}" style="text-decoration: none;"><img src="${LIVE_ORIGIN}${BADGE_PATH}" width="110" height="32" alt="IGNITE" style="display: block; width: 110px; height: 32px; border: 0;" /></a></td>
                          <td style="padding: 0 14px;"><div style="width: 0; height: 18px; border-left: 1px solid #5e4a8c;"></div></td>
                          <td style="font: 400 14px/1 ${FONT}; color: #cfc6ee;">${escapeHtml(section)}</td>
                        </tr>
                      </table>
                      ${hero}
                    </td>
                  </tr>
                  <tr>
                    <td class="member-pad" style="padding: ${lead ? '32px' : '44px'} 40px 40px 40px;">
                      ${heading}
                      ${contentHtml}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="member-pad" style="padding: 24px 40px 0 40px; font: 400 12px/1.7 ${FONT}; color: #7d7a87;">
                <div>IGNITE Startup Club · Leuphana Universität Lüneburg</div>
                <div>${links}</div>
                <div>Fragen? ${footerLink(globalConfig.contactEmail, `mailto:${globalConfig.contactEmail}`)}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
