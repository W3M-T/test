/**
 * Alexa custom skill endpoint. Configure the skill's HTTPS endpoint as
 * https://<your-domain>/api/alexa ("My development endpoint has a certificate from a trusted
 * certificate authority"). See integrations/alexa/README.md.
 */
import { handleAlexa } from '@/lib/alexa/handler';
import type { AlexaEnvelope } from '@/lib/alexa/types';
import { verifyAlexaRequest } from '@/lib/alexa/verify';
import { serverEnv } from '@/lib/env';
import { getDeviceStore } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

export async function POST(req: Request): Promise<Response> {
  const env = serverEnv();
  const raw = await req.text();
  let envelope: AlexaEnvelope;
  try {
    envelope = JSON.parse(raw) as AlexaEnvelope;
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  if (!envelope?.request?.type) return new Response('Bad request', { status: 400 });

  if (env.verifyAlexaSignature) {
    const result = await verifyAlexaRequest({
      rawBody: raw,
      certUrl: req.headers.get('signaturecertchainurl'),
      signature256: req.headers.get('signature-256'),
      timestamp: envelope.request.timestamp,
    });
    if (!result.ok) {
      console.warn('[alexa] rejected request:', result.reason);
      return new Response('Request verification failed', { status: 400 });
    }
  }

  const appId = envelope.context?.System?.application?.applicationId ?? envelope.session?.application?.applicationId;
  if (!env.alexaSkillId) {
    // Without a skill id any Alexa skill could call this endpoint and act for linked users, so
    // production fails closed. Development and tests accept any skill.
    if (isProduction()) {
      console.error('[alexa] ALEXA_SKILL_ID is not set; rejecting the request.');
      return new Response('Alexa skill is not configured', { status: 503 });
    }
  } else if (appId !== env.alexaSkillId) {
    return new Response('Unknown skill', { status: 400 });
  }

  try {
    const body = await handleAlexa(envelope, { store: getDeviceStore(), siteUrl: env.siteUrl });
    return Response.json(body);
  } catch (err) {
    console.error('[alexa] handler error', err);
    // Never leave a speaker hanging: a spoken error for intents, nothing for events.
    const isEvent = /^(AudioPlayer|PlaybackController|System)\./.test(envelope.request.type);
    return Response.json(isEvent
      ? { version: '1.0', response: {} }
      : { version: '1.0', response: { outputSpeech: { type: 'SSML', ssml: '<speak>Sorry, something went wrong. Please try again.</speak>' }, shouldEndSession: true } });
  }
}
