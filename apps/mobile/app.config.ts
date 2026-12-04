import type { ExpoConfig } from 'expo/config';

const projectId = process.env.EAS_PROJECT_ID;
const webHost = process.env.EXPO_PUBLIC_WEB_HOST ?? 'poddn.app';
// Crash reporting: the Sentry plugin (source-map upload) is only added when an org is configured.
const sentryPlugin: [string, Record<string, unknown>][] = process.env.SENTRY_ORG
  ? [['@sentry/react-native/expo', { organization: process.env.SENTRY_ORG, project: process.env.SENTRY_PROJECT ?? 'poddn-mobile', url: 'https://sentry.io/' }]]
  : [];

const config: ExpoConfig = {
  name: 'Poddn',
  slug: 'poddn',
  scheme: 'poddn',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  userInterfaceStyle: 'dark',
  backgroundColor: '#050505',
  ios: {
    bundleIdentifier: process.env.IOS_BUNDLE_ID ?? 'app.poddn.mobile',
    // v1 ships iPhone-only (no iPad layouts/screenshots yet).
    supportsTablet: false,
    associatedDomains: [`applinks:${webHost}`],
    infoPlist: {
      NSMicrophoneUsageDescription: 'Poddn uses your microphone (or your glasses’ mic) to record blurbs and voice replies.',
      NSSpeechRecognitionUsageDescription: 'Poddn listens for hands-free commands like “next”, “like that” and “reply”.',
      UIBackgroundModes: ['audio'],
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: process.env.ANDROID_PACKAGE ?? 'app.poddn.mobile',
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      backgroundColor: '#050505',
    },
    permissions: ['RECORD_AUDIO', 'BLUETOOTH_CONNECT'],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          { scheme: 'https', host: webHost, pathPrefix: '/b/' },
          { scheme: 'https', host: webHost, pathPrefix: '/u/' },
          { scheme: 'https', host: webHost, pathPattern: '/@.*' },
        ],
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
        microphonePermission: 'Poddn uses your microphone (or your glasses’ mic) to record blurbs and voice replies.',
        enableBackgroundPlayback: true,
      },
    ],
    [
      'expo-speech-recognition',
      {
        microphonePermission: 'Poddn uses your microphone (or your glasses’ mic) to record blurbs and voice replies.',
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
        color: '#FF2D6F',
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'Poddn uses your photo library so you can choose a profile picture.',
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    'expo-secure-store',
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
