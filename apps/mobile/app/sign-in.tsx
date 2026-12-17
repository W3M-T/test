import { MIN_AGE } from '@poddn/core';
import { openLegal } from '@/lib/legal';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AccountScreen, Button, Faint, Muted, accountStyles } from '@/components/account-card';
import { getApi } from '@/lib/api';
import * as AppleAuthentication from 'expo-apple-authentication';
import { appleAvailable, appleCredential, googleConfigured, googleCredential, SocialCancelled } from '@/lib/social-auth';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

export default function SignIn() {
  const router = useRouter();
  const toast = useToast();
  const { mode, setProfile } = useSession();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code' | 'password'>('email');
  const [password, setPassword] = useState('');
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

  /** For accounts that have a password (made on the website). */
  const withPassword = async () => {
    setBusy(true);
    try {
      const p = await api.signInWithPassword(email.trim().toLowerCase(), password);
      setProfile(p);
      toast(`Welcome, @${p.handle}`, 'success');
      router.back();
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
    <AccountScreen
      eyebrow={step === 'email' ? 'Log in or sign up · free' : step === 'password' ? 'Log in' : 'Check your email'}
      title={step === 'email' ? 'Every kind of parent, welcome' : step === 'password' ? 'Log in with a password' : 'Enter your code'}
      backIcon="close"
      center
    >
      {step === 'email' ? (
        <Muted>
          Moms, dads, grandparents, step-parents, single parents, foster and adoptive parents, guardians, and anyone helping raise a kid.
          Only your @username is shown, and there’s no camera, ever.
        </Muted>
      ) : step === 'password' ? (
        <Muted>For accounts that have a password. You can always use an emailed code instead.</Muted>
      ) : (
        <Muted>We sent a 6-digit code to {email.trim()}.{mode === 'demo' ? ' (Demo mode: any 6 digits work.)' : ''}</Muted>
      )}
      {step === 'email' ? (
        <>
          <View style={accountStyles.field}>
            <Text style={accountStyles.label}>Email</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={colors.textTertiary}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              autoFocus
              style={accountStyles.input}
              onSubmitEditing={() => validEmail && void send()}
              accessibilityLabel="Email address"
            />
            <Faint style={{ fontSize: 13 }}>No passwords. We’ll email you a 6-digit code — easy to read out loud, too.</Faint>
          </View>
          <Button title={busy ? 'Sending…' : 'Email me a code'} onPress={() => void send()} disabled={!validEmail || busy} />
          <Pressable onPress={() => setStep('password')} accessibilityRole="button" style={styles.change}>
            <Text style={accountStyles.link}>Have a password? Log in with it</Text>
          </Pressable>
          {apple || google ? <Text style={styles.or}>or</Text> : null}
          {apple ? (
            // Apple's own button, as App Review expects.
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
              cornerRadius={24}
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
      ) : step === 'password' ? (
        <>
          <View style={accountStyles.field}>
            <Text style={accountStyles.label}>Email</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={colors.textTertiary}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              textContentType="username"
              style={accountStyles.input}
              accessibilityLabel="Email address"
            />
          </View>
          <View style={accountStyles.field}>
            <Text style={accountStyles.label}>Password</Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={colors.textTertiary}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="password"
              textContentType="password"
              autoFocus={validEmail}
              style={accountStyles.input}
              onSubmitEditing={() => validEmail && password && void withPassword()}
              accessibilityLabel="Password"
            />
          </View>
          <Button title={busy ? 'Logging in…' : 'Log in'} onPress={() => void withPassword()} disabled={!validEmail || !password || busy} />
          <Pressable onPress={() => { setStep('email'); setPassword(''); }} accessibilityRole="button" style={styles.change}>
            <Text style={accountStyles.link}>Email me a code instead</Text>
          </Pressable>
        </>
      ) : (
        <>
          <View style={accountStyles.field}>
            <Text style={accountStyles.label}>Code</Text>
            <TextInput
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
              placeholder="000 000"
              placeholderTextColor={colors.textTertiary}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              autoFocus
              style={[accountStyles.input, styles.code]}
              onSubmitEditing={() => code.length === 6 && void verify()}
              accessibilityLabel="Six digit code"
            />
          </View>
          <Button title={busy ? 'Checking…' : 'Continue'} onPress={() => void verify()} disabled={code.length !== 6 || busy} />
          <Pressable onPress={() => { setStep('email'); setCode(''); }} accessibilityRole="button" style={styles.change}>
            <Text style={accountStyles.link}>Use a different email</Text>
          </Pressable>
        </>
      )}
      <Text style={styles.legal}>
        By continuing you agree to the{' '}
        <Text style={styles.legalLink} onPress={() => openLegal('terms')} accessibilityRole="link">Terms</Text>,{' '}
        <Text style={styles.legalLink} onPress={() => openLegal('privacy')} accessibilityRole="link">Privacy Policy</Text> and{' '}
        <Text style={styles.legalLink} onPress={() => openLegal('guidelines')} accessibilityRole="link">Community Guidelines</Text>.
        You must be {MIN_AGE} or older. Listening never requires an account.
      </Text>
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  code: { height: 68, textAlign: 'center', fontSize: 30, letterSpacing: 9, fontFamily: fonts.extrabold, fontVariant: ['tabular-nums'] },
  or: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 13, textAlign: 'center' },
  social: { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  google: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#dadce0' },
  socialText: { fontFamily: fonts.bold, fontSize: 16 },
  googleText: { color: '#1f1f1f' },
  change: { alignSelf: 'center', paddingVertical: 4 },
  legalLink: { color: colors.accentSoft, fontFamily: fonts.bold },
  legal: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, textAlign: 'center' },
});
