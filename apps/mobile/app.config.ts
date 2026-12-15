import type { ExpoConfig } from 'expo/config';

// Android push (Firebase Cloud Messaging): google-services.json from the Firebase console, stored on
// EAS as the file variable GOOGLE_SERVICES_JSON (docs/APP_STORE.md, Google Play step 6).
const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || undefined;

// The EAS project @pensygroup/poddn (EAS_PROJECT_ID overrides it, e.g. for a fork).
const projectId = process.env.EAS_PROJECT_ID ?? 'ef2fdc20-0969-4504-941d-b7c1caebf069';
const webHost = process.env.EXPO_PUBLIC_WEB_HOST ?? 'poddn.com';
// Links open the app on both the bare domain and www: the site serves from www (poddn.com 308s
// there), and Apple and Google check each host's own file without following redirects.
const bareHost = webHost.replace(/^www\./, '');
const linkHosts = [bareHost, `www.${bareHost}`];
// Crash reporting: the Sentry plugin (source-map upload) is only added when an org is configured.
// Social sign-in (see docs/social-sign-in-setup.md). The Google iOS client ID is a public identifier;
// EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID overrides it ("off" leaves Google out). Apple needs no keys.
const googleIosEnv = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
const googleIosClientId = googleIosEnv === 'off' ? '' : googleIosEnv || '72373325976-2pp1an0k9pv1ius4mtjarglmkdcen7ur.apps.googleusercontent.com';
const googlePlugin: [string, Record<string, unknown>][] = googleIosClientId
  ? [['@react-native-google-signin/google-signin', { iosUrlScheme: `com.googleusercontent.apps.${googleIosClientId.replace(/\.apps\.googleusercontent\.com$/, '')}` }]]
  : [];
const sentryPlugin: [string, Record<string, unknown>][] = process.env.SENTRY_ORG
  ? [['@sentry/react-native/expo', { organization: process.env.SENTRY_ORG, project: process.env.SENTRY_PROJECT ?? 'poddn-mobile', url: 'https://sentry.io/' }]]
  : [];

const config: ExpoConfig = {
  name: 'Poddn',
  slug: 'poddn',
  owner: 'pensygroup',
  scheme: 'poddn',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  userInterfaceStyle: 'dark',
  backgroundColor: '#050505',
  ios: {
    bundleIdentifier: process.env.IOS_BUNDLE_ID ?? 'app.poddn.mobile',
    // Pensy Group LLC's Apple Developer team. The first EAS build registers the App ID for the
    // bundle ID under this team, with Sign in with Apple (from expo-apple-authentication).
    appleTeamId: process.env.APPLE_TEAM_ID ?? '7ARWF4RSX3',
    // v1 ships iPhone-only (no iPad layouts/screenshots yet).
    supportsTablet: false,
    usesAppleSignIn: true,
    // Which paths open the app on iOS is decided by the site's apple-app-site-association
    // (apps/web/app/.well-known/apple-app-site-association): /b, /u, /@, /listen and /link.
    associatedDomains: linkHosts.map((h) => `applinks:${h}`),
    infoPlist: {
      NSMicrophoneUsageDescription: 'Poddn uses your microphone (or your glasses’ mic) to record pods and voice replies.',
      NSSpeechRecognitionUsageDescription: 'Poddn listens for hands-free commands like “next”, “like that” and “reply”.',
      UIBackgroundModes: ['audio'],
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: process.env.ANDROID_PACKAGE ?? 'app.poddn.mobile',
    ...(googleServicesFile ? { googleServicesFile } : {}),
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      backgroundColor: '#050505',
    },
    permissions: ['RECORD_AUDIO', 'BLUETOOTH_CONNECT'],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: linkHosts.flatMap((host) => [
          { scheme: 'https', host, pathPrefix: '/b/' },
          { scheme: 'https', host, pathPrefix: '/u/' },
          { scheme: 'https', host, pathPattern: '/@.*' },
          // Handled by app/+native-intent.tsx (listener → feed, device pairing → Settings › Devices).
          { scheme: 'https', host, path: '/listen' },
          { scheme: 'https', host, pathPrefix: '/listen/' },
          { scheme: 'https', host, path: '/link' },
          { scheme: 'https', host, pathPrefix: '/link/' },
        ]),
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: {
    bundler: 'metro',
    output: 'single',
    favicon: './assets/images/favicon.png',
  },
  plugins: [
    'expo-router',
    [
      'expo-audio',
      {
        microphonePermission: 'Poddn uses your microphone (or your glasses’ mic) to record pods and voice replies.',
        enableBackgroundPlayback: true,
      },
    ],
    [
      'expo-speech-recognition',
      {
        microphonePermission: 'Poddn uses your microphone (or your glasses’ mic) to record pods and voice replies.',
        speechRecognitionPermission: 'Poddn listens for hands-free commands like “next”, “like that” and “reply”.',
      },
    ],
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash-icon.png',
        imageWidth: 160,
        backgroundColor: '#050505',
      },
    ],
    [
      'expo-notifications',
      {
        color: '#08BEF5',
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'Poddn uses your photo library so you can choose a profile picture and share photos in your team chat.',
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    'expo-secure-store',
    'expo-apple-authentication',
    ...googlePlugin,
    'expo-updates',
    ...sentryPlugin,
    'expo-web-browser',
    'expo-font',
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    ...(projectId ? { eas: { projectId } } : {}),
  },
  updates: projectId ? { url: `https://u.expo.dev/${projectId}` } : undefined,
  runtimeVersion: { policy: 'appVersion' },
};

export default config;
