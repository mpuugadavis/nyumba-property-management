import React, { createContext, useContext, useState } from 'react';
import {
  View,
  Image,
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
        {
          color: muted ? p.muted : p.ink,
          fontSize: big ? 21 : 14,
          lineHeight: big ? 29 : 21,
          includeFontPadding: false,
        },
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
          borderRadius: 14,
          padding: 16,
          gap: 9,
          marginBottom: 12,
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
        paddingVertical: 12,
        borderRadius: 10,
        backgroundColor: danger ? p.danger : secondary ? p.card : p.accent,
        borderWidth: secondary ? 1 : 0,
        borderColor: p.line,
        opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
        alignItems: 'center',
        marginVertical: 2,
        minHeight: 46,
        justifyContent: 'center',
        flexShrink: 0,
      })}
    >
      <Text
        style={{
          fontWeight: '700',
          fontSize: 13,
          lineHeight: 20,
          includeFontPadding: false,
          textAlign: 'center',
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
          minHeight: 46,
          fontSize: 14,
          lineHeight: 21,
          includeFontPadding: false,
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
      <ScrollView
        horizontal
        style={{ flexGrow: 0, minHeight: 48 }}
        contentContainerStyle={{ alignItems: 'center', paddingVertical: 2 }}
        showsHorizontalScrollIndicator={false}
      >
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

export function WorkspaceHeader({ name, busy, refresh }: any) {
  const { p, t } = useUi();
  return (
    <View
      style={{
        backgroundColor: '#102E35',
        paddingHorizontal: 20,
        paddingVertical: 17,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <View style={{ flex: 1 }}>
        <Txt
          style={{
            fontSize: 25,
            lineHeight: 32,
            fontWeight: '800',
            color: '#fff',
            letterSpacing: -0.8,
          }}
        >
          Nyumba<Txt style={{ color: '#D5A94B', fontSize: 25 }}>.</Txt>
        </Txt>
        <Txt style={{ color: '#B8CECB', fontSize: 12, marginTop: 3 }}>{name}</Txt>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Refresh')}
        disabled={busy}
        onPress={refresh}
        style={{
          width: 42,
          height: 42,
          borderRadius: 21,
          backgroundColor: '#24454B',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: busy ? 0.5 : 1,
        }}
      >
        <NavIcon name="refresh" color="white" size={20} />
      </Pressable>
    </View>
  );
}
export function Dashboard({ data }: any) {
  const { p, t } = useUi();
  const cash = (n: number) => 'UGX ' + Math.round(n || 0).toLocaleString('en-UG');
  return (
    <>
      <Txt
        style={{
          fontSize: 10,
          letterSpacing: 1.7,
          color: p.muted,
          fontWeight: '700',
          marginBottom: 8,
        }}
      >
        YOUR WORKSPACE
      </Txt>
      <Txt
        big
        style={{
          fontSize: 26,
          lineHeight: 34,
          fontWeight: '800',
          letterSpacing: -0.7,
          marginBottom: 7,
        }}
      >
        Your portfolio, at a glance.
      </Txt>
      <Txt muted style={{ fontSize: 12, marginBottom: 22 }}>
        A little clarity. More peace of mind.
      </Txt>
      <Card
        style={{ backgroundColor: p.accent, borderColor: p.accent, padding: 22, marginBottom: 12 }}
      >
        <Txt style={{ fontSize: 11, color: '#D4EEE7', letterSpacing: 1 }}>
          {t('Rent received').toUpperCase()}
        </Txt>
        <Txt
          style={{
            fontSize: 32,
            lineHeight: 42,
            color: 'white',
            fontWeight: '800',
            letterSpacing: -1,
            marginVertical: 5,
          }}
        >
          {cash(data.summary.cash)}
        </Txt>
        <Txt style={{ fontSize: 11, color: '#D4EEE7' }}>Manually recorded · all time</Txt>
      </Card>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Card style={{ flex: 1, padding: 14 }}>
          <Txt muted style={{ fontSize: 11 }}>
            {t('Outstanding rent')}
          </Txt>
          <Txt style={{ fontWeight: '800', fontSize: 19, lineHeight: 27 }}>
            {cash(data.summary.balance)}
          </Txt>
          <Txt muted style={{ fontSize: 10 }}>
            {cash(data.summary.overdue)} overdue
          </Txt>
        </Card>
        <Card style={{ flex: 1, padding: 14 }}>
          <Txt muted style={{ fontSize: 11 }}>
            Occupancy
          </Txt>
          <Txt style={{ fontWeight: '800', fontSize: 25, lineHeight: 30 }}>
            {data.summary.occupancy}%
          </Txt>
          <Txt muted style={{ fontSize: 10 }}>
            {data.summary.occupied} occupied · {data.summary.vacant} vacant
          </Txt>
        </Card>
      </View>
    </>
  );
}
export function BottomNav({ tab, select }: any) {
  const { p, t } = useUi();
  const [more, setMore] = useState(false);
  const items = [
    ['⌂', 'Overview'],
    ['▦', 'Properties'],
    ['♙', 'Tenants'],
    ['＋', 'Rent records'],
    ['☰', 'More'],
  ];
  return (
    <>
      <View
        style={{
          flexDirection: 'row',
          borderTopWidth: 1,
          borderColor: p.line,
          backgroundColor: p.card,
          paddingTop: 7,
          paddingBottom: 7,
        }}
      >
        {items.map(([icon, name]) => {
          const active =
            tab === name || (name === 'More' && ['Receipts', 'Reports', 'Settings'].includes(tab));
          return (
            <Pressable
              key={name}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={t(name)}
              onPress={() => (name === 'More' ? setMore(true) : select(name))}
              style={{
                flex: 1,
                minHeight: 58,
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: 2,
                gap: 4,
              }}
            >
              <View
                style={{
                  width: 43,
                  height: 29,
                  borderRadius: 10,
                  backgroundColor: active ? p.soft : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <NavIcon name={name} color={active ? p.accent : p.muted} />
              </View>
              <Text
                style={{
                  fontSize: 10,
                  lineHeight: 16,
                  includeFontPadding: false,
                  textAlign: 'center',
                  fontWeight: active ? '700' : '500',
                  color: active ? p.accent : p.muted,
                }}
              >
                {name === 'Rent records' ? t('Rent records') : t(name)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {more && (
        <Sheet title="More" close={() => setMore(false)}>
          {['Receipts', 'Reports', 'Settings'].map((name) => (
            <Btn
              key={name}
              secondary
              onPress={() => {
                setMore(false);
                select(name);
              }}
            >
              {name}
            </Btn>
          ))}
        </Sheet>
      )}
    </>
  );
}

const navigationIcons: Record<string, any> = {
  Overview: require('../assets/nav/home.png'),
  Properties: require('../assets/nav/properties.png'),
  Tenants: require('../assets/nav/tenants.png'),
  'Rent records': require('../assets/nav/plus.png'),
  More: require('../assets/nav/more.png'),
  refresh: require('../assets/nav/refresh.png'),
};
export function NavIcon({ name, color, size = 22 }: any) {
  return (
    <Image source={navigationIcons[name]} style={{ width: size, height: size, tintColor: color }} />
  );
}
