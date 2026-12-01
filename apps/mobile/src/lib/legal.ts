import * as WebBrowser from 'expo-web-browser';
import { config } from './config';

export const LEGAL_PAGES = {
  terms: { path: '/terms', label: 'Terms of Service' },
  privacy: { path: '/privacy', label: 'Privacy Policy' },
  guidelines: { path: '/guidelines', label: 'Community Guidelines' },
  safety: { path: '/safety', label: 'Safety & reporting' },
  support: { path: '/support', label: 'Help & support' },
} as const;

export type LegalPage = keyof typeof LEGAL_PAGES;

/** Open a policy page from the website in an in-app browser. */
export function openLegal(page: LegalPage) {
  return WebBrowser.openBrowserAsync(`${config.webUrl}${LEGAL_PAGES[page].path}`).catch(() => {});
}
