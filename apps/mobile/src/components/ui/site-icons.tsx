/**
 * The website's own icons (apps/web/components/Icons.tsx), drawn from the same paths, so the
 * feed, rail and bottom bar look the same in the app as on poddn.com.
 */
import type { ReactNode } from 'react';
import { Platform, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type SiteIconName = 'heart' | 'reply' | 'chat' | 'share' | 'bookmark' | 'more' | 'trash' | 'home' | 'user' | 'mic' | 'play' | 'pause';

type Draw = (color: string, filled: boolean) => ReactNode;

const DRAW: Record<SiteIconName, Draw> = {
  heart: (c, f) => <Path fill={f ? c : 'none'} d="M12 20.3s-7.6-4.6-9.2-9.4C1.7 7.4 3.8 4 7.2 4c2 0 3.5 1.1 4.8 2.8C13.3 5.1 14.8 4 16.8 4c3.4 0 5.5 3.4 4.4 6.9-1.6 4.8-9.2 9.4-9.2 9.4Z" />,
  reply: () => (
    <>
      <Path d="M4.5 18.5V7.8A3.3 3.3 0 0 1 7.8 4.5h8.4a3.3 3.3 0 0 1 3.3 3.3v5.4a3.3 3.3 0 0 1-3.3 3.3H8.4l-3.9 2Z" />
      <Path d="M9 8.8v3.6M12 7.6v6M15 9.2v2.8" />
    </>
  ),
  chat: () => <Path d="M20.5 12a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1-4.3A8.5 8.5 0 1 1 20.5 12Z" />,
  share: () => <Path d="M20.5 3.5 10.2 13.8M20.5 3.5l-6.6 17-3.7-6.7-6.7-3.7 17-6.6Z" />,
  bookmark: (c, f) => <Path fill={f ? c : 'none'} d="M6.5 3.8h11a1 1 0 0 1 1 1v15.4l-6.5-4.1-6.5 4.1V4.8a1 1 0 0 1 1-1Z" />,
  more: (c) => (
    <>
      <Circle cx="5" cy="12" r="1.6" fill={c} stroke="none" />
      <Circle cx="12" cy="12" r="1.6" fill={c} stroke="none" />
      <Circle cx="19" cy="12" r="1.6" fill={c} stroke="none" />
    </>
  ),
  trash: () => <Path d="M4.5 6.5h15M9.5 6.5V4.8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.7M6.5 6.5l.8 12.7a1.5 1.5 0 0 0 1.5 1.3h6.4a1.5 1.5 0 0 0 1.5-1.3l.8-12.7M10 10.5v6M14 10.5v6" />,
  home: () => (
    <>
      <Path d="M3.5 10.5 12 3.5l8.5 7" />
      <Path d="M5.5 9v11h13V9" />
    </>
  ),
  user: () => (
    <>
      <Circle cx="12" cy="8" r="4" />
      <Path d="M4 20.5c1.4-4 4.4-6 8-6s6.6 2 8 6" />
    </>
  ),
  mic: () => (
    <>
      <Rect x="8.5" y="2.8" width="7" height="12" rx="3.5" />
      <Path d="M5 11.5a7 7 0 0 0 14 0M12 18.5v2.7" />
    </>
  ),
  play: (c) => <Path fill={c} stroke="none" d="M8 5.2v13.6a1 1 0 0 0 1.5.9l10.6-6.8a1 1 0 0 0 0-1.7L9.5 4.3A1 1 0 0 0 8 5.2Z" />,
  pause: (c) => (
    <>
      <Rect x="6" y="4.5" width="4.2" height="15" rx="1.4" fill={c} stroke="none" />
      <Rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4" fill={c} stroke="none" />
    </>
  ),
};

export function SiteIcon({ name, size = 22, color = '#fff', filled = false }: { name: SiteIconName; size?: number; color?: string; filled?: boolean }) {
  const svg = (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
      {DRAW[name](color, filled)}
    </Svg>
  );
  // Same as <Icon>: on web an <svg> isn't positioned, so it would paint under <Glass> layers.
  return Platform.OS === 'web' ? <View pointerEvents="none">{svg}</View> : svg;
}
