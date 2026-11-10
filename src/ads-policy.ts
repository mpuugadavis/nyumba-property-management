// Only the authenticated landlord overview uses this policy. Fail closed for missing plans.
export function canShowAdSense(subscription: any, userAgent: string, online: boolean) {
  return (
    online &&
    !/\bNyumbaAndroid\/\d+\b/.test(userAgent) &&
    subscription?.name === 'Nyumba Free' &&
    subscription?.ad_free === false &&
    subscription?.ads_eligible === true
  );
}
export const ADSENSE_PUBLISHER = 'ca-pub-7160254651478679';
export const ADSENSE_SLOT = '1314553762';
