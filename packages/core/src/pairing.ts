/**
 * Device pairing: the device shows or speaks a 6-digit code, and the user types it
 * into the phone app (Settings → Devices) or at /link on the web.
 */
export const PAIRING_CODE_LENGTH = 6;
export const PAIRING_TTL_MINUTES = 10;

export function isValidPairingCode(code: string): boolean {
  return new RegExp(`^\\d{${PAIRING_CODE_LENGTH}}$`).test(code.replace(/\s/g, ''));
}

export function normalizePairingCode(code: string): string {
  return code.replace(/\D/g, '').slice(0, PAIRING_CODE_LENGTH);
}

/** "482915" → "482 915" for display. */
export function displayPairingCode(code: string): string {
  const c = normalizePairingCode(code);
  return `${c.slice(0, 3)} ${c.slice(3)}`;
}

/** SSML for speakers: digits read one at a time, with a pause in the middle. */
export function pairingCodeSSML(code: string): string {
  const c = normalizePairingCode(code);
  return `<say-as interpret-as="digits">${c.slice(0, 3)}</say-as><break time="400ms"/><say-as interpret-as="digits">${c.slice(3)}</say-as>`;
}

/** Plain-text spoken version for TTS engines without SSML: "4 8 2. 9 1 5" */
export function spokenPairingCode(code: string): string {
  const c = normalizePairingCode(code);
  return `${c.slice(0, 3).split('').join(' ')}. ${c.slice(3).split('').join(' ')}`;
}
