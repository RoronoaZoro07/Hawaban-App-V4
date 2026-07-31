import React from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { theme } from '../theme';

export function FormField({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  autoCapitalize = 'none',
  editable = true,
  testID,
  multiline,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'email-address' | 'number-pad' | 'decimal-pad' | 'phone-pad';
  autoCapitalize?: 'none' | 'sentences' | 'words';
  editable?: boolean;
  testID?: string;
  multiline?: boolean;
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, multiline && styles.multiline, !editable && styles.disabled]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.muted}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        editable={editable}
        multiline={multiline}
        testID={testID}
      />
    </View>
  );
}

export function PrimaryButton({
  label,
  onPress,
  loading,
  disabled,
  testID,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  const isDisabled = disabled || loading;
  const bg =
    variant === 'primary'
      ? theme.colors.brandPrimary
      : variant === 'danger'
      ? theme.colors.error
      : theme.colors.surfaceSecondary;
  const fg =
    variant === 'primary'
      ? theme.colors.onBrandPrimary
      : variant === 'danger'
      ? '#FFFFFF'
      : theme.colors.onSurface;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={isDisabled}
      style={[styles.btn, { backgroundColor: bg, opacity: isDisabled ? 0.5 : 1 }]}
      testID={testID}
      activeOpacity={0.85}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={[styles.btnText, { color: fg }]}>{label}</Text>
      )}
    </TouchableOpacity>
  );
}

export function RolePicker({
  value,
  onChange,
  testID,
}: {
  value: string;
  onChange: (v: string) => void;
  testID?: string;
}) {
  const roles = [
    { key: 'salesman', label: 'Salesman' },
    { key: 'sales_manager', label: 'Manager' },
    { key: 'admin', label: 'Admin' },
    { key: 'super_admin', label: 'Super Admin' },
  ];
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.label}>Role</Text>
      <View style={styles.segRow}>
        {roles.map((r) => {
          const active = r.key === value;
          return (
            <TouchableOpacity
              key={r.key}
              onPress={() => onChange(r.key)}
              style={[styles.segItem, active && styles.segItemActive]}
              testID={testID ? `${testID}-${r.key}` : `role-${r.key}`}
              activeOpacity={0.85}
            >
              <Text style={[styles.segText, active && styles.segTextActive]}>{r.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export function SelectField<T extends { id: string; label: string; tone?: 'default' | 'warning' | 'muted' }>({
  label,
  value,
  options,
  onChange,
  placeholder = 'Select...',
  testID,
}: {
  label: string;
  value: string | null | undefined;
  options: T[];
  onChange: (v: string | null) => void;
  placeholder?: string;
  testID?: string;
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.selectList}>
        <TouchableOpacity
          style={[styles.selectItem, !value && styles.selectItemActive]}
          onPress={() => onChange(null)}
          testID={testID ? `${testID}-none` : undefined}
        >
          <Text style={[styles.selectItemText, !value && styles.selectItemTextActive]}>
            {placeholder}
          </Text>
        </TouchableOpacity>
        {options.map((o) => {
          const active = o.id === value;
          const isWarning = o.tone === 'warning';
          return (
            <TouchableOpacity
              key={o.id}
              onPress={() => onChange(o.id)}
              // Order matters: warning styles must come LAST so they win over
              // the "active" (green) look — an on-leave salesman must never
              // look like a normal available pick.
              style={[
                styles.selectItem,
                active && !isWarning && styles.selectItemActive,
                isWarning && styles.selectItemWarning,
                isWarning && active && styles.selectItemWarningActive,
              ]}
              testID={testID ? `${testID}-${o.id}` : undefined}
            >
              <Text
                style={[
                  styles.selectItemText,
                  active && !isWarning && styles.selectItemTextActive,
                  isWarning && styles.selectItemTextWarning,
                ]}
              >
                {o.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export function ErrorText({ children, testID }: { children?: string | null; testID?: string }) {
  if (!children) return null;
  return (
    <Text style={styles.errorText} testID={testID}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  fieldWrap: {
    gap: 6,
  },
  label: {
    fontSize: theme.font.sm,
    fontWeight: '600',
    color: theme.colors.onSurfaceSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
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
  multiline: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  disabled: {
    opacity: 0.6,
  },
  btn: {
    paddingVertical: 14,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  btnText: {
    fontSize: theme.font.lg,
    fontWeight: '700',
  },
  segRow: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.md,
    padding: 4,
    gap: 4,
  },
  segItem: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: theme.radius.sm,
    alignItems: 'center',
  },
  segItemActive: {
    backgroundColor: theme.colors.brandPrimary,
  },
  segText: {
    fontSize: theme.font.base,
    fontWeight: '600',
    color: theme.colors.onSurfaceSecondary,
  },
  segTextActive: {
    color: theme.colors.onBrandPrimary,
  },
  selectList: {
    gap: 6,
  },
  selectItem: {
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: 12,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  selectItemActive: {
    backgroundColor: theme.colors.brandTertiary,
    borderColor: theme.colors.brandPrimary,
  },
  selectItemText: {
    fontSize: theme.font.base,
    color: theme.colors.onSurfaceSecondary,
  },
  selectItemTextActive: {
    color: theme.colors.brandPrimary,
    fontWeight: '600',
  },
  selectItemWarning: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 2,
  },
  selectItemWarningActive: {
    backgroundColor: '#FDE68A',
    borderColor: '#B45309',
    borderWidth: 2,
  },
  selectItemTextWarning: {
    color: '#92400E',
    fontWeight: '800',
  },
  errorText: {
    color: theme.colors.error,
    fontSize: theme.font.sm,
    marginTop: 4,
  },
});
