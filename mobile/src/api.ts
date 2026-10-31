import * as SecureStore from 'expo-secure-store';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';

export type Row = Record<string, any>;
export const API = (process.env.EXPO_PUBLIC_API_URL || '').replace(/\/$/, '');
export const configured =
  /^https:\/\/[^/?#]+$/.test(API) ||
  (process.env.EXPO_PUBLIC_TEST_BUILD === '1' && /^http:\/\/[^/?#]+$/.test(API));
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export const client = {
  token: '' as string,
  onUnauthorized: undefined as undefined | (() => Promise<void>),
  async request(path: string, body?: Row, method?: string): Promise<any> {
    if (!configured)
      throw new Error(
        'Nyumba’s online service is being prepared. Sign-in will work after hosting is connected.',
      );
    if (!path.startsWith('/api/')) throw new Error('Invalid service request');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch(API + path, {
        method: method || (body === undefined ? 'GET' : 'POST'),
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/json',
          ...(this.token ? { Authorization: 'Bearer ' + this.token } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const data = await response
        .json()
        .catch(() => ({ error: 'The server returned an unreadable response.' }));
      if (!response.ok) {
        if (response.status === 401 && this.token && this.onUnauthorized)
          await this.onUnauthorized();
        throw new ApiError(data.error || 'Request failed', response.status);
      }
      return data;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new Error(
        'Unable to reach Nyumba. Check your connection. A submitted rent entry must be checked before creating another.',
      );
    } finally {
      clearTimeout(timer);
    }
  },
  async setToken(token: string) {
    await SecureStore.setItemAsync('nyumba.session', token);
    this.token = token;
  },
  async forgetToken() {
    await SecureStore.deleteItemAsync('nyumba.session');
    this.token = '';
  },
  async file(path: string, name: string, mime = 'application/pdf', print = false) {
    if (!configured || !this.token || !FileSystem.cacheDirectory || !path.startsWith('/api/'))
      throw new Error('Sign in to download this file.');
    const uri = FileSystem.cacheDirectory + name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const result = await FileSystem.downloadAsync(API + path, uri, {
      headers: { Authorization: 'Bearer ' + this.token },
      cache: false,
    });
    if (result.status !== 200) {
      await FileSystem.deleteAsync(uri, { idempotent: true });
      throw new ApiError('File unavailable. Check your connection and sign-in.', result.status);
    }
    if (print) await Print.printAsync({ uri: result.uri });
    else {
      if (!(await Sharing.isAvailableAsync()))
        throw new Error('File sharing is unavailable on this phone.');
      await Sharing.shareAsync(result.uri, {
        mimeType: mime,
        dialogTitle: 'Choose WhatsApp, select the tenant and tap Send',
      });
    }
  },
};
export const money = (value: number) =>
  'UGX ' + new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(value || 0);
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Kampala' });
export const draftKey = (owner: string) => 'nyumba.pending.' + owner;
