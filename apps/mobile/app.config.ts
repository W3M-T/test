import type { ExpoConfig } from 'expo/config';

const projectId = process.env.EAS_PROJECT_ID;
const webHost = process.env.EXPO_PUBLIC_WEB_HOST ?? 'vox.app';

const config: ExpoConfig = {
  name: 'Vox',
  slug: 'vox',
  scheme: 'vox',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  userInterfaceStyle: 'dark',
  backgroundColor: '#0D0623',
  ios: {
    bundleIdentifier: process.env.IOS_BUNDLE_ID ?? 'app.vox.mobile',
    supportsTablet: true,
    associatedDomains: [`applinks:${webHost}`],
    infoPlist: {
      NSMicrophoneUsageDescription: 'Vox uses your microphone (or your glasses’ mic) to record blurbs and voice replies.',
      NSSpeechRecognitionUsageDescription: 'Vox listens for hands-free commands like “next”, “like that” and “reply”.',
      UIBackgroundModes: ['audio'],
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: process.env.ANDROID_PACKAGE ?? 'app.vox.mobile',
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      backgroundColor: '#0D0623',
    },
    permissions: ['RECORD_AUDIO', 'BLUETOOTH_CONNECT'],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [{ scheme: 'https', host: webHost, pathPrefix: '/b/' }, { scheme: 'https', host: webHost, pathPrefix: '/u/' }],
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
        microphonePermission: 'Vox uses your microphone (or your glasses’ mic) to record blurbs and voice replies.',
        enableBackgroundPlayback: true,
      },
    ],
    [
      'expo-speech-recognition',
      {
        microphonePermission: 'Vox uses your microphone (or your glasses’ mic) to record blurbs and voice replies.',
        speechRecognitionPermission: 'Vox listens for hands-free commands like “next”, “like that” and “reply”.',
      },
    ],
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash-icon.png',
        imageWidth: 160,
        backgroundColor: '#0D0623',
      },
    ],
    [
      'expo-notifications',
      {
        color: '#FF2D6F',
      },
    ],
    'expo-secure-store',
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
