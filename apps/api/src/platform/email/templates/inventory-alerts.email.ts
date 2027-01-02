// The two inventory alert emails: names the household typed, escaped by `html`.
import {
  TRANSACTIONAL_EMAIL_HEADERS,
  html,
  plainText,
  renderLayout,
  resolveEmailRenderContext,
  type EmailRenderContext,
  type RenderedEmail,
} from '@marinoscar/platform-api/email';

import { expiringLink, listNames, LOW_LINK, type InventoryAlertData } from '../../notifications/inventory-alerts.words';

export type InventoryAlertEmailData = InventoryAlertData;

function render(title: string, intro: string, link: string, data: InventoryAlertData, ctx?: EmailRenderContext): RenderedEmail {
  const context = resolveEmailRenderContext(ctx);
  const names = listNames(data);
  const ctaUrl = context.appUrl ? `${context.appUrl.replace(/\/+$/, '')}${link}` : undefined;
  const ctaLabel = ctaUrl ? 'Open inventory' : undefined;
  const bodyHtml = html`<p style="margin:0 0 16px 0;">${intro}</p>
    <p style="margin:0;"><strong>${names}</strong></p>`;
  return {
    subject: `${title} on ${context.appName}`,
    html: renderLayout({ title, previewText: intro, bodyHtml, ctaLabel, ctaUrl }, context),
    text: plainText({ title, lines: [intro, '', names], ctaLabel, ctaUrl }, context),
    headers: { ...TRANSACTIONAL_EMAIL_HEADERS },
  };
}

export const inventoryExpiringEmail = (data: InventoryAlertEmailData, ctx?: EmailRenderContext): RenderedEmail =>
  render('Expiring soon or expired', 'These are about to expire or have expired:', expiringLink(data), data, ctx);

export const inventoryLowEmail = (data: InventoryAlertEmailData, ctx?: EmailRenderContext): RenderedEmail =>
  render('Running low', 'There is less of these than you keep:', LOW_LINK, data, ctx);
