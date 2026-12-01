/** The slice of the Alexa Skills Kit request/response JSON that Poddn uses. */
export interface AlexaSlot {
  name: string;
  value?: string;
  resolutions?: {
    resolutionsPerAuthority?: { status?: { code?: string }; values?: { value: { name: string; id: string } }[] }[];
  };
}

export interface AlexaIntent {
  name: string;
  slots?: Record<string, AlexaSlot>;
}

export interface AlexaRequest {
  type: string;
  requestId: string;
  timestamp: string;
  locale?: string;
  intent?: AlexaIntent;
  token?: string;
  offsetInMilliseconds?: number;
  error?: { type: string; message: string };
  reason?: string;
}

export interface AlexaEnvelope {
  version: string;
  session?: { new?: boolean; application?: { applicationId: string }; user?: { userId: string } };
  context?: {
    System?: { application?: { applicationId: string }; user?: { userId: string }; device?: { supportedInterfaces?: Record<string, unknown> } };
    AudioPlayer?: { token?: string; offsetInMilliseconds?: number; playerActivity?: string };
  };
  request: AlexaRequest;
}

export interface AudioItem {
  stream: { url: string; token: string; expectedPreviousToken?: string; offsetInMilliseconds: number };
  metadata?: {
    title?: string;
    subtitle?: string;
    art?: { sources: { url: string }[] };
    backgroundImage?: { sources: { url: string }[] };
  };
}

export type AlexaDirective =
  | { type: 'AudioPlayer.Play'; playBehavior: 'REPLACE_ALL' | 'ENQUEUE' | 'REPLACE_ENQUEUED'; audioItem: AudioItem }
  | { type: 'AudioPlayer.Stop' }
  | { type: 'AudioPlayer.ClearQueue'; clearBehavior: 'CLEAR_ENQUEUED' | 'CLEAR_ALL' };

export interface AlexaResponseBody {
  version: '1.0';
  response: {
    outputSpeech?: { type: 'SSML'; ssml: string };
    reprompt?: { outputSpeech: { type: 'SSML'; ssml: string } };
    card?: { type: 'Simple'; title: string; content: string };
    directives?: AlexaDirective[];
    shouldEndSession?: boolean;
  };
}
