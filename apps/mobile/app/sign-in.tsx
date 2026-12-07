import { BRAND, MIN_AGE } from '@poddn/core';
import { openLegal } from '@/lib/legal';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Aurora } from '@/components/ui/aurora';
import { Glass } from '@/components/ui/glass';
import { GradientButton } from '@/components/ui/gradient-button';
import { ScreenHeader } from '@/components/ui/screen-header';
import { getApi } from '@/lib/api';
import * as AppleAuthentication from 'expo-apple-authentication';
import { appleAvailable, appleCredential, googleConfigured, googleCredential, SocialCancelled } from '@/lib/social-auth';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';
import { colors, fonts, type } from '@/theme';

export default function SignIn() {
  const router = useRouter();
  const toast = useToast();
  const { mode, setProfile } = useSession();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const api = getApi();
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const [apple, setApple] = useState(false);
  const google = mode === 'live' && googleConfigured();
  useEffect(() => {
    if (mode === 'live') void appleAvailable().then(setApple);
  }, [mode]);

  const social = async (provider: 'apple' | 'google') => {
    setBusy(true);
    try {
      const cred = provider === 'apple' ? await appleCredential() : await googleCredential();
      const p = await api.signInWithIdToken(cred);
      setProfile(p);
      toast(`Welcome, @${p.handle}`, 'success');
      router.back();
    } catch (e) {
      if (!(e instanceof SocialCancelled)) toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    setBusy(true);
    try {
      await api.sendCode(email.trim().toLowerCase());
      setStep('code');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    try {
      const p = await api.verifyCode(email.trim().toLowerCase(), code.trim());
      setProfile(p);
      toast(`Welcome, @${p.handle}`, 'success');
      router.back();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Aurora topic="relationships" active={false} />
      <ScreenHeader backIcon="close" />
      <View style={styles.body}>
        <Text style={type.hero}>{step === 'email' ? `Say hi to ${BRAND.name}` : 'Check your email'}</Text>
        <Text style={styles.sub}>
          {step === 'email'
            ? 'No passwords. We’ll email you a 6-digit code — easy to read out loud, too.'
            : `We sent a code to ${email.trim()}.${mode === 'demo' ? ' (Demo mode: any 6 digits work.)' : ''}`}
        </Text>
        <Glass style={styles.inputBox} intensity={35}>
          {step === 'email' ? (
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={colors.textTertiary}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              autoFocus
              style={styles.input}
              onSubmitEditing={() => validEmail && send()}
              accessibilityLabel="Email address"
            />
          ) : (
            <TextInput
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              placeholderTextColor={colors.textTertiary}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              autoFocus
              style={[styles.input, styles.code]}
              onSubmitEditing={() => code.length === 6 && verify()}
              accessibilityLabel="Six digit code"
            />
          )}
        </Glass>
        {step === 'email' ? (
          <>
            <GradientButton title="Email me a code" size="lg" onPress={send} disabled={!validEmail} loading={busy} />
            {apple || google ? <Text style={styles.or}>or</Text> : null}
            {apple ? (
              // Apple's own button, as App Review expects.
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                cornerRadius={27}
                style={styles.social}
                onPress={() => { if (!busy) void social('apple'); }}
              />
            ) : null}
            {google ? (
              <Pressable style={[styles.social, styles.google]} onPress={() => social('google')} disabled={busy} accessibilityRole="button" accessibilityLabel="Continue with Google">
                <Text style={[styles.socialText, styles.googleText]}>G  Continue with Google</Text>
              </Pressable>
            ) : null}
          </>
        ) : (
          <>
            <GradientButton title="Continue" size="lg" onPress={verify} disabled={code.length !== 6} loading={busy} />
            <GradientButton title="Use a different email" variant="secondary" onPress={() => { setStep('email'); setCode(''); }} />
          </>
        )}
        <Text style={styles.legal}>
          By continuing you agree to the{' '}
          <Text style={styles.legalLink} onPress={() => openLegal('terms')} accessibilityRole="link">Terms</Text>,{' '}
          <Text style={styles.legalLink} onPress={() => openLegal('privacy')} accessibilityRole="link">Privacy Policy</Text> and{' '}
          <Text style={styles.legalLink} onPress={() => openLegal('guidelines')} accessibilityRole="link">Community Guidelines</Text>.
          You must be {MIN_AGE} or older. Listening never requires an account.
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { flex: 1, paddingHorizontal: 22, paddingTop: 24, gap: 16 },
  sub: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  inputBox: { borderRadius: 18, paddingHorizontal: 16, height: 58, justifyContent: 'center', marginTop: 8 },
  input: { color: colors.text, fontFamily: fonts.semibold, fontSize: 18, height: '100%' },
  code: { letterSpacing: 10, fontSize: 26, textAlign: 'center', fontFamily: fonts.bold },
  or: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 13, textAlign: 'center' },
  social: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  google: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#dadce0' },
  socialText: { fontFamily: fonts.bold, fontSize: 17 },
  googleText: { color: '#1f1f1f' },
  legalLink: { color: colors.accentSoft, fontFamily: fonts.bold },
  legal: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, textAlign: 'center', marginTop: 'auto', marginBottom: 32 },
});
