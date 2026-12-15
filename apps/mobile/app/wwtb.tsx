/**
 * WWTB, the team board, inside the app (for people on the WWTB roster; the entry points only show
 * for them, and the board itself checks the roster on every call).
 *
 * The page is wwtb.poddn.com in a web view, signed in with this app's account: the app hands the
 * page its access token (only on the WWTB site) and sends a fresh one whenever the page asks, so
 * the page never signs in or refreshes on its own (see apps/web/lib/wwtb/embedded.ts). Links to
 * other sites open in the browser. Photos come from the library through the app: Poddn never asks
 * for the camera.
 *
 * Builds without the web view module (before it shipped) open the site in the browser instead.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, TurboModuleRegistry, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GradientButton } from '@/components/ui/gradient-button';
import { config } from '@/lib/config';
import { getSupabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

const ORIGIN = config.wwtbUrl;
const HOST = (() => {
  try {
    return new URL(ORIGIN).host;
  } catch {
    return 'wwtb.poddn.com';
  }
})();

/** The web view, when this build has it. Required lazily: importing it without the module would crash. */
function loadWebView(): ComponentType<Record<string, unknown>> | null {
  try {
    if (!TurboModuleRegistry.get('RNCWebViewModule')) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('react-native-webview') as { WebView: ComponentType<Record<string, unknown>> }).WebView;
  } catch {
    return null;
  }
}

/** Only pages on the WWTB site itself, e.g. "/chat"; anything else opens the board. */
function safePath(p: string | undefined): string {
  return p && /^\/[A-Za-z0-9/_-]*$/.test(p) && !p.startsWith('//') ? p : '/';
}

function sameSite(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.host === HOST;
  } catch {
    return false;
  }
}

async function freshToken(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  // getSession refreshes an expired session first.
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Up to 4 photos from the library, shrunk like the website does (1600 px), as base64 JPEG. */
async function pickPhotos(): Promise<{ name: string; type: string; data: string }[]> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return [];
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 4, quality: 1 });
  if (res.canceled) return [];
  const out: { name: string; type: string; data: string }[] = [];
  for (const a of res.assets.slice(0, 4)) {
    const long = Math.max(a.width || 0, a.height || 0);
    const scale = long > 1600 ? 1600 / long : 1;
    let ctx = ImageManipulator.manipulate(a.uri);
    if (scale < 1) ctx = ctx.resize({ width: Math.round(a.width * scale), height: Math.round(a.height * scale) });
    const ref = await ctx.renderAsync();
    const saved = await ref.saveAsync({ compress: 0.85, format: SaveFormat.JPEG, base64: true });
    if (saved.base64) out.push({ name: 'photo.jpg', type: 'image/jpeg', data: saved.base64 });
  }
  return out;
}

export default function Wwtb() {
  const { path } = useLocalSearchParams<{ path?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const WebView = useMemo(loadWebView, []);
  const view = useRef<{ injectJavaScript(js: string): void } | null>(null);
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const start = useMemo(() => `${ORIGIN}${safePath(path)}`, [path]);

  // Older builds: the site in the browser, as before.
  useEffect(() => {
    if (WebView) return;
    void Linking.openURL(start).catch(() => {});
    router.back();
  }, [WebView, start, router]);

  useEffect(() => {
    void freshToken().then(setToken);
  }, []);

  /** Runs only on the WWTB site, so the token never reaches another page. */
  const send = (js: string) => view.current?.injectJavaScript(`(function(){if(location.host!==${JSON.stringify(HOST)})return;${js}})();true;`);

  // The app refreshed its session: hand the page the new token.
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      if (event === 'TOKEN_REFRESHED' && session) send(`window.__poddnSetToken&&window.__poddnSetToken(${JSON.stringify(session.access_token)})`);
      if (event === 'SIGNED_OUT') router.back();
    });
    return () => data.subscription.unsubscribe();
  }, [router]);

  const onMessage = (e: { nativeEvent: { data: string; url?: string } }) => {
    if (e.nativeEvent.url && !sameSite(e.nativeEvent.url)) return;
    let msg: { type?: string } = {};
    try {
      msg = JSON.parse(e.nativeEvent.data) as { type?: string };
    } catch {
      return;
    }
    if (msg.type === 'close') router.back();
    else if (msg.type === 'token') {
      void freshToken().then((t) => t && send(`window.__poddnSetToken&&window.__poddnSetToken(${JSON.stringify(t)})`));
    } else if (msg.type === 'photos') {
      void pickPhotos()
        .catch(() => [])
        .then((list) => send(`window.__poddnPhotos&&window.__poddnPhotos(${JSON.stringify(list)})`));
    }
  };

  /** The WWTB site stays here; anything else (links in the chat) opens in the browser. Embedded players load in place. */
  const onShouldStartLoadWithRequest = (req: { url: string; isTopFrame?: boolean; mainDocumentURL?: string }) => {
    if (req.isTopFrame === false) return true;
    if (sameSite(req.url) || req.url === 'about:blank') return true;
    if (/^(https?|mailto|tel):/i.test(req.url)) void Linking.openURL(req.url).catch(() => {});
    return false;
  };

  if (!WebView) return <View style={styles.root} />;

  if (token === null) {
    return (
      <View style={[styles.root, styles.center, { paddingTop: insets.top }]}>
        <Text style={styles.title}>Sign in to Poddn first</Text>
        <Text style={styles.body}>WWTB uses your Poddn account.</Text>
        <GradientButton title="Back" onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {token ? (
        <WebView
          ref={view}
          source={{ uri: start }}
          // Set before the page's own scripts run, and only on the WWTB site.
          injectedJavaScriptBeforeContentLoaded={`(function(){if(location.host!==${JSON.stringify(HOST)})return;window.__PODDN_APP__={token:${JSON.stringify(token)},v:1};})();true;`}
          onMessage={onMessage}
          onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
          onOpenWindow={(e: { nativeEvent: { targetUrl: string } }) => { void Linking.openURL(e.nativeEvent.targetUrl).catch(() => {}); }}
          setSupportMultipleWindows={false}
          originWhitelist={['https://*']}
          allowsInlineMediaPlayback
          // The edge swipe goes back to Poddn (the screen's own gesture), not through page history.
          allowsBackForwardNavigationGestures={false}
          sharedCookiesEnabled={false}
          incognito={false}
          pullToRefreshEnabled={false}
          bounces={false}
          decelerationRate="normal"
          style={styles.web}
          containerStyle={styles.web}
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustContentInsets={false}
          keyboardDisplayRequiresUserAction={false}
          onError={() => setFailed(true)}
          onHttpError={(e: { nativeEvent: { statusCode: number } }) => { if (e.nativeEvent.statusCode >= 500) setFailed(true); }}
          onLoadStart={() => setFailed(false)}
          startInLoadingState
          renderLoading={() => (
            <View style={[StyleSheet.absoluteFill, styles.center]}>
              <ActivityIndicator color={colors.accent} />
            </View>
          )}
        />
      ) : (
        <View style={[styles.root, styles.center]}>
          <ActivityIndicator color={colors.accent} />
        </View>
      )}
      {failed ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: colors.bg }]}>
          <Text style={styles.title}>Can’t reach WWTB</Text>
          <Text style={styles.body}>Check your connection and try again.</Text>
          <GradientButton title="Try again" onPress={() => { setFailed(false); view.current?.injectJavaScript('location.reload();true;'); }} />
          <Text style={styles.link} onPress={() => router.back()}>Back to Poddn</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050505' },
  web: { flex: 1, backgroundColor: '#050505' },
  center: { alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 20, textAlign: 'center' },
  body: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, textAlign: 'center' },
  link: { color: colors.accent, fontFamily: fonts.semibold, fontSize: 15, marginTop: 8 },
});
