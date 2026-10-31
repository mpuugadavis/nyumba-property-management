import React, { createContext, useContext, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Switch,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { light, Palette } from './theme';
export const Ui = createContext<{ p: Palette; t: (s: string) => string }>({
  p: light,
  t: (s) => s,
});
export const useUi = () => useContext(Ui);
export function Txt({ children, muted = false, big = false, style }: any) {
  const { p } = useUi();
  return (
    <Text
      style={[
        { color: muted ? p.muted : p.ink, fontSize: big ? 24 : 15, lineHeight: big ? 32 : 23 },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export function Card({ children, style }: any) {
  const { p } = useUi();
  return (
    <View
      style={[
        {
          backgroundColor: p.card,
          borderColor: p.line,
          borderWidth: 1,
          borderRadius: 16,
          padding: 18,
          gap: 10,
          marginBottom: 14,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
export function Btn({
  children,
  onPress,
  disabled = false,
  secondary = false,
  danger = false,
}: any) {
  const { p, t } = useUi();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        paddingHorizontal: 16,
        paddingVertical: 13,
        borderRadius: 10,
        backgroundColor: danger ? p.danger : secondary ? p.soft : p.accent,
        opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
        alignItems: 'center',
        marginVertical: 3,
      })}
    >
      <Text
        style={{
          fontWeight: '700',
          fontSize: 15,
          color: danger ? 'white' : secondary ? p.ink : p === light ? 'white' : '#082821',
        }}
      >
        {typeof children === 'string' ? t(children) : children}
      </Text>
    </Pressable>
  );
}
export function Field({
  label,
  value,
  onChange,
  number = false,
  secret = false,
  multiline = false,
  placeholder = '',
  editable = true,
}: any) {
  const { p, t } = useUi();
  return (
    <View style={{ gap: 5, marginBottom: 9 }}>
      <Txt style={{ fontSize: 13, fontWeight: '600' }}>{t(label)}</Txt>
      <TextInput
        accessibilityLabel={t(label)}
        value={String(value ?? '')}
        editable={editable}
        onChangeText={onChange}
        keyboardType={number ? 'number-pad' : /email/i.test(label) ? 'email-address' : 'default'}
        secureTextEntry={secret}
        autoCapitalize="none"
        autoCorrect={false}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={p.muted}
        style={{
          borderColor: p.line,
          borderWidth: 1,
          borderRadius: 9,
          padding: 12,
          color: p.ink,
          backgroundColor: p.bg,
          minHeight: 48,
          ...(multiline ? { minHeight: 80, textAlignVertical: 'top' } : {}),
        }}
      />
    </View>
  );
}
export function Choices({ label, value, onChange, options }: any) {
  const { p, t } = useUi();
  return (
    <View style={{ gap: 6, marginBottom: 12 }}>
      <Txt style={{ fontSize: 13, fontWeight: '600' }}>{t(label)}</Txt>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {options.map((o: any) => (
          <Pressable
            key={String(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: String(value) === String(o.value) }}
            onPress={() => onChange(o.value)}
            style={{
              padding: 11,
              borderRadius: 8,
              marginRight: 7,
              backgroundColor: String(value) === String(o.value) ? p.accent : p.bg,
              borderColor: p.line,
              borderWidth: 1,
            }}
          >
            <Text
              style={{ color: String(value) === String(o.value) ? '#fff' : p.ink, maxWidth: 240 }}
            >
              {t(o.label)}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
export function Toggle({ label, value, onChange }: any) {
  const { p, t } = useUi();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 }}>
      <Switch value={!!value} onValueChange={onChange} trackColor={{ true: p.accent }} />
      <Txt style={{ flex: 1 }}>{t(label)}</Txt>
    </View>
  );
}
export function Sheet({ title, close, children }: any) {
  const { p, t } = useUi();
  return (
    <Modal animationType="slide" onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }}>
        <View
          style={{
            padding: 18,
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Txt big style={{ flex: 1, fontWeight: '700' }}>
            {t(title)}
          </Txt>
          <Btn secondary onPress={close}>
            Close
          </Btn>
        </View>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 18, paddingTop: 0, paddingBottom: 45 }}
          >
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
export type FormField = {
  key: string;
  label: string;
  type?: string;
  options?: { value: any; label: string }[];
  required?: boolean;
};
export function Form({
  fields,
  initial = {},
  submit,
  busy = false,
  label = 'Save',
  change,
}: {
  fields: FormField[];
  initial?: any;
  submit: (b: any) => Promise<void>;
  busy?: boolean;
  label?: string;
  change?: (b: any, k: string) => any;
}) {
  const [b, set] = useState<any>(initial);
  const [error, setError] = useState('');
  const [working, work] = useState(false);
  const setValue = (key: string, value: any) =>
    set((old: any) => {
      const next = { ...old, [key]: value };
      return change ? change(next, key) : next;
    });
  return (
    <>
      <Card>
        {fields.map((f) =>
          f.type === 'select' ? (
            <Choices
              key={f.key}
              label={f.label}
              value={b[f.key]}
              options={f.options || []}
              onChange={(v: any) => setValue(f.key, v)}
            />
          ) : f.type === 'boolean' ? (
            <Toggle
              key={f.key}
              label={f.label}
              value={b[f.key]}
              onChange={(v: boolean) => setValue(f.key, v)}
            />
          ) : (
            <Field
              key={f.key}
              label={f.label}
              value={b[f.key]}
              number={f.type === 'number'}
              secret={f.type === 'password'}
              multiline={f.type === 'notes'}
              onChange={(v: string) => setValue(f.key, v)}
            />
          ),
        )}
        {error && <Txt style={{ color: '#B84343' }}>{error}</Txt>}
        <Btn
          disabled={busy || working}
          onPress={async () => {
            setError('');
            work(true);
            try {
              const result = { ...b };
              for (const f of fields) {
                if (f.required !== false && (result[f.key] === undefined || result[f.key] === ''))
                  throw Error(f.label + ' is required.');
                if (f.type === 'number' && result[f.key] !== '')
                  result[f.key] = Number(result[f.key]);
              }
              await submit(result);
            } catch (e: any) {
              setError(e.message);
            } finally {
              work(false);
            }
          }}
        >
          {working ? 'Saving…' : label}
        </Btn>
      </Card>
    </>
  );
}
export function Loading() {
  return (
    <View style={{ padding: 30 }}>
      <ActivityIndicator size="large" />
      <Txt muted>Loading your records…</Txt>
    </View>
  );
}
