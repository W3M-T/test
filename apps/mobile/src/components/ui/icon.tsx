import {
  ArrowLeft, AudioLines, BadgeCheck, Ban, Bell, Bookmark, Captions, Check, ChevronLeft, ChevronRight, CircleUser,
  Ear, Ellipsis, FastForward, Flag, Gamepad2, Gauge, Glasses, Hash, Headphones, Heart, House, Link, Lock, LogOut, MessageCircle, Mic,
  MicOff, Pause, Play, Plus, Radio, Reply, RotateCcw, Search, Send, Settings, Share2, SkipBack, SkipForward,
  Smartphone, Sparkles, Speaker, Square, TrendingUp, User, Users, VenetianMask, Volume2, VolumeX, X, Zap,
  type LucideIcon,
} from 'lucide-react-native';
import { Platform, View } from 'react-native';
import { colors } from '@/theme';

const ICONS = {
  back: ArrowLeft, waves: AudioLines, verified: BadgeCheck, block: Ban, bell: Bell, bookmark: Bookmark,
  captions: Captions, check: Check, 'chevron-left': ChevronLeft, 'chevron-right': ChevronRight, profile: CircleUser,
  ear: Ear, more: Ellipsis, fast: FastForward, flag: Flag, gamepad: Gamepad2, gauge: Gauge, glasses: Glasses, hash: Hash,
  headphones: Headphones, heart: Heart, home: House, link: Link, lock: Lock, logout: LogOut, comment: MessageCircle, mic: Mic,
  'mic-off': MicOff, pause: Pause, play: Play, plus: Plus, radio: Radio, reply: Reply, replay: RotateCcw,
  search: Search, send: Send, settings: Settings, share: Share2, prev: SkipBack, next: SkipForward,
  phone: Smartphone, sparkles: Sparkles, speaker: Speaker, stop: Square, trending: TrendingUp, user: User,
  users: Users, incognito: VenetianMask, volume: Volume2, mute: VolumeX, close: X, zap: Zap,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name, size = 22, color = colors.text, filled = false, strokeWidth = 2,
}: {
  name: IconName;
  size?: number;
  color?: string;
  filled?: boolean;
  strokeWidth?: number;
}) {
  const C = ICONS[name];
  const svg = <C size={size} color={color} fill={filled ? color : 'transparent'} strokeWidth={strokeWidth} />;
  // On web an <svg> is not a positioned element, so it would paint *under* the absolutely
  // positioned blur/tint layers of <Glass>. A View wrapper (position: relative) fixes order.
  return Platform.OS === 'web' ? <View pointerEvents="none">{svg}</View> : svg;
}
