import type { Row } from './api';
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
import { light, Palette, website } from './theme';
import { textFace } from './fonts';
export const Ui = createContext<{ p: Palette; t: (s: string) => string }>({
  p: light,
  t: (s) => s,
});
export const useUi = () => useContext(Ui);
export function Txt({ children, muted = false, big = false, style, ...rest }: any) {
  const flat = StyleSheet.flatten(style) || {};
  const heading = big || Number(flat.fontSize) >= 18;
  const { p } = useUi();
  return (
    <Text
      {...rest}
      style={[
        {
          color: muted ? p.muted : p.ink,
          fontSize: big ? website.typography.heading : website.typography.body,
          lineHeight: big ? website.typography.headingLine : website.typography.bodyLine,
          includeFontPadding: false,
        },
        style,
        textFace(heading, flat.fontWeight || (big ? 700 : 400)),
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
          borderRadius: website.radius.card,
          paddingHorizontal: website.spacing.cardX,
          paddingVertical: website.spacing.cardY,
          gap: 8,
          marginBottom: website.spacing.cardGap,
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
        paddingHorizontal: website.spacing.buttonX,
        paddingVertical: website.spacing.buttonY,
        borderRadius: website.radius.button,
        backgroundColor: danger ? p.danger : secondary ? p.secondary : p.accent,
        borderWidth: secondary ? 1 : 0,
        borderColor: p.secondaryLine,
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
          ...textFace(false, 600),
          fontSize: website.typography.button,
          lineHeight: website.typography.buttonLine,
          includeFontPadding: false,
          textAlign: 'center',
          color: danger ? 'white' : secondary ? p.secondaryInk : p === light ? 'white' : '#082821',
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
    <View style={{ gap: website.spacing.fieldGap, marginBottom: website.spacing.fieldBottom }}>
      <Txt style={{ fontSize: website.typography.fieldLabel, fontWeight: '600', color: p.label }}>
        {t(label)}
      </Txt>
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
          borderColor: p.inputLine,
          borderWidth: 1,
          borderRadius: website.radius.input,
          padding: 12,
          color: p.inputInk,
          backgroundColor: p.input,
          minHeight: 43,
          ...textFace(false, 400),
          fontSize: website.typography.input,
          lineHeight: website.typography.inputLine,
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
              style={{
                ...textFace(false, 400),
                fontSize: 12,
                lineHeight: 18,
                color: String(value) === String(o.value) ? '#fff' : p.ink,
                maxWidth: 240,
              }}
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
        backgroundColor: p.card,
        borderBottomWidth: 1,
        borderColor: p.line,
        paddingHorizontal: 17,
        height: 76,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <View style={{ flex: 1 }}>
        <Txt
          style={{
            fontSize: 30,
            lineHeight: 39,
            fontWeight: '800',
            letterSpacing: -1,
            color: p.ink,
          }}
        >
          Nyumba
        </Txt>
        <Txt muted style={{ fontSize: 11, lineHeight: 16 }}>
          {name}
        </Txt>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Refresh')}
        disabled={busy}
        onPress={refresh}
        style={{
          width: 42,
          height: 42,
          borderRadius: 7,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: busy ? 0.5 : 1,
        }}
      >
        <NavIcon name="refresh" color={p.muted} size={20} />
      </Pressable>
    </View>
  );
}
export function Dashboard({ data, onOutstanding }: any) {
  const { p, t } = useUi();
  const cash = (n: number) => 'UGX ' + Math.round(n || 0).toLocaleString('en-UG');
  const metrics = [
    {
      label: 'Rent received',
      value: cash(data.summary.cash),
      note: 'Cash recorded \u00b7 all time',
    },
    {
      label: 'Tenants with outstanding rent',
      value: String(data.summary.outstanding_tenants || 0),
      note: 'View and sort these tenants separately',
    },
    {
      label: 'Occupancy',
      value: data.summary.occupancy + '%',
      note: data.summary.occupied + ' occupied \u00b7 ' + data.summary.vacant + ' vacant',
    },
    {
      label: 'Your properties',
      value: String(data.properties.filter((p: Row) => !p.deleted_at).length),
      note:
        data.units.filter(
          (u: Row) => !data.properties.find((p: Row) => p.id === u.property_id)?.deleted_at,
        ).length + ' rental units in your properties',
    },
  ];
  return (
    <>
      <Txt
        style={{
          fontSize: 10,
          letterSpacing: 1.65,
          color: p.accent,
          fontWeight: '700',
          marginBottom: 11,
        }}
      >
        YOUR PORTFOLIO
      </Txt>
      <Txt
        big
        style={{
          fontSize: website.typography.pageHeading,
          lineHeight: website.typography.pageHeadingLine,
          fontWeight: '700',
          letterSpacing: -1.1,
          marginBottom: 10,
        }}
      >
        Your properties, at a glance.
      </Txt>
      <Txt muted style={{ fontSize: 12, marginBottom: 22 }}>
        A little clarity. More peace of mind.
      </Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 20 }}>
        {metrics.map((m) => (
          <View
            key={m.label}
            style={{
              width: '48%',
              flexGrow: 1,
              backgroundColor: p.metric,
              borderWidth: 1,
              borderColor: p.line,
              borderRadius: 9,
              paddingVertical: 14,
              paddingHorizontal: 12,
            }}
          >
            <Txt style={{ fontSize: 10, lineHeight: 15, fontWeight: '500', color: p.metricLabel }}>
              {t(m.label)}
            </Txt>
            <Txt
              big
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={{
                fontSize: 21,
                lineHeight: 29,
                letterSpacing: -0.6,
                fontWeight: '700',
                marginTop: 15,
              }}
            >
              {m.value}
            </Txt>
            <Txt style={{ fontSize: 9, lineHeight: 15.3, color: p.metricNote, marginTop: 9 }}>
              {m.note}
            </Txt>
            {m.label === 'Tenants with outstanding rent' && onOutstanding && (
              <Pressable
                accessibilityRole="button"
                onPress={onOutstanding}
                style={{ paddingTop: 8, paddingBottom: 4 }}
              >
                <Txt style={{ fontSize: 11, fontWeight: '600', color: p.accent }}>View tenants</Txt>
              </Pressable>
            )}
          </View>
        ))}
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
          backgroundColor: p === light ? '#102E35' : p.card,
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
                  backgroundColor: active ? '#1E494B' : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <NavIcon name={name} color={active ? '#E2F0E9' : '#9EB5B5'} />
              </View>
              <Text
                style={{
                  ...textFace(false, 400),
                  fontSize: 12,
                  lineHeight: 18,
                  includeFontPadding: false,
                  textAlign: 'center',
                  color: active ? '#E2F0E9' : '#9EB5B5',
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
