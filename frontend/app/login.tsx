import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { theme } from '@/src/theme';
import { api } from '@/src/api';
import { useAuth } from '@/src/auth';
import { PrimaryButton, ErrorText } from '@/src/components/Form';
import { showToast } from '@/src/components/Toast';

export default function Login() {
  const router = useRouter();
  const { signIn } = useAuth();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const requestOtp = async () => {
    setError(null);
    if (!isEmailValid) {
      setError('Please enter a valid email address.');
      return;
    }
    setLoading(true);
    try {
      const res: any = await api.requestOtp(email.trim().toLowerCase());
      setStep('code');
      // In dev/preview the backend may return the code to speed testing
      if (res && typeof res.dev_otp === 'string') {
        setCode(res.dev_otp);
        showToast(`Dev mode: OTP ${res.dev_otp} auto-filled`, 'success');
      } else {
        showToast(`Verification code sent to ${email}`, 'success');
      }
    } catch (e: any) {
      setError(e.message || 'Failed to send code.');
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async () => {
    setError(null);
    if (code.length !== 6) {
      setError('Enter the 6-digit code from your email.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.verifyOtp(email.trim().toLowerCase(), code.trim());
      await signIn(res.token, res.user);
      // Navigate based on role
      if (res.user.role === 'super_admin') router.replace('/(admin)/dashboard');
      else if (res.user.role === 'sales_manager') router.replace('/(manager)/dashboard');
      else router.replace('/(salesman)/home');
    } catch (e: any) {
      setError(e.message || 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={styles.hero}>
        <LinearGradient
          colors={['#1E3620', '#2F5233', '#94B49F']}
          style={StyleSheet.absoluteFill}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 1, y: 1 }}
        />
        <SafeAreaView edges={['top']} style={styles.heroContent}>
          <View style={styles.badge}>
            <Feather name="trending-up" size={14} color={theme.colors.brandPrimary} />
            <Text style={styles.badgeText}>SalesBeat</Text>
          </View>
          <View style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: theme.spacing.xl }}>
            <Text style={styles.heroTitle}>Sell smarter,{'\n'}stay in sync.</Text>
            <Text style={styles.heroSubtitle}>
              Track retailers, orders and payments on the move.
            </Text>
          </View>
        </SafeAreaView>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.form}
      >
        <ScrollView
          contentContainerStyle={styles.formInner}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.formCard}>
            <Text style={styles.title} testID="login-title">
              {step === 'email' ? 'Sign in to your account' : 'Enter verification code'}
            </Text>
            <Text style={styles.subtitle}>
              {step === 'email'
                ? "We'll email you a one-time code to sign in securely."
                : `A 6-digit code was sent to ${email}.`}
            </Text>

            {step === 'email' ? (
              <View style={styles.fieldWrap}>
                <Text style={styles.label}>Work email</Text>
                <TextInput
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="name@company.com"
                  placeholderTextColor={theme.colors.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  testID="login-email-input"
                  onSubmitEditing={requestOtp}
                  returnKeyType="send"
                />
                <ErrorText testID="login-error">{error}</ErrorText>
                <PrimaryButton
                  label="Send code"
                  onPress={requestOtp}
                  loading={loading}
                  testID="login-send-code-button"
                />
              </View>
            ) : (
              <View style={styles.fieldWrap}>
                <Text style={styles.label}>6-digit code</Text>
                <TextInput
                  style={[styles.input, styles.codeInput]}
                  value={code}
                  onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  placeholderTextColor={theme.colors.muted}
                  keyboardType="number-pad"
                  maxLength={6}
                  testID="login-otp-input"
                  onSubmitEditing={verifyOtp}
                  returnKeyType="done"
                  autoFocus
                />
                <ErrorText testID="login-error">{error}</ErrorText>
                <PrimaryButton
                  label="Verify & sign in"
                  onPress={verifyOtp}
                  loading={loading}
                  testID="login-verify-button"
                />
                <TouchableOpacity
                  onPress={() => {
                    setStep('email');
                    setCode('');
                    setError(null);
                  }}
                  style={styles.linkBtn}
                  testID="login-change-email"
                >
                  <Feather name="arrow-left" size={14} color={theme.colors.brandPrimary} />
                  <Text style={styles.linkText}>Change email</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          <Text style={styles.legal}>By signing in you agree to SalesBeat's terms.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  hero: {
    height: 320,
    position: 'relative',
    backgroundColor: theme.colors.brandPrimary,
  },
  heroContent: {
    padding: theme.spacing.xl,
    flex: 1,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.95)',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
  },
  badgeText: {
    fontSize: theme.font.sm,
    fontWeight: '800',
    color: theme.colors.brandPrimary,
    letterSpacing: 0.4,
  },
  heroTitle: {
    fontSize: 32,
    fontWeight: '800',
    color: '#FFFFFF',
    lineHeight: 38,
  },
  heroSubtitle: {
    fontSize: theme.font.base,
    color: '#DFE9E1',
    marginTop: 8,
    lineHeight: 20,
  },
  form: { flex: 1, marginTop: -theme.spacing.xl },
  formInner: {
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
  },
  formCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.xl,
    gap: theme.spacing.md,
    ...theme.shadow.md,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: theme.colors.onSurface,
  },
  subtitle: {
    fontSize: theme.font.base,
    color: theme.colors.muted,
    lineHeight: 20,
  },
  fieldWrap: {
    gap: theme.spacing.md,
    marginTop: theme.spacing.sm,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.onSurfaceSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  input: {
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: 14,
    fontSize: theme.font.lg,
    color: theme.colors.onSurface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  codeInput: {
    fontSize: 26,
    letterSpacing: 12,
    textAlign: 'center',
    fontWeight: '700',
  },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'center',
    marginTop: theme.spacing.sm,
    paddingVertical: 8,
  },
  linkText: {
    color: theme.colors.brandPrimary,
    fontSize: theme.font.base,
    fontWeight: '700',
  },
  legal: {
    textAlign: 'center',
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: theme.spacing.md,
  },
});
