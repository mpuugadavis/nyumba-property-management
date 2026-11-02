export const APK_PATH = '/downloads/nyumba-android-v0.7.0.apk';
export const APK_FILENAME = 'Nyumba-Android-v0.7.0.apk';
export const publicDownloads = new Set([APK_PATH, '/downloads/nyumba-android-v0.7.0.json']);
export const apkHeaders = {
  'Content-Type': 'application/vnd.android.package-archive',
  'Content-Disposition': `attachment; filename="${APK_FILENAME}"`,
  'Cache-Control': 'public, max-age=86400, immutable',
  'X-Content-Type-Options': 'nosniff',
};
