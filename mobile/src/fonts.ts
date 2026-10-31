// Static font faces downloaded from the website's exact Google Fonts stylesheet.
// Embedded in Android assets/fonts by the release script; no network font loading.
export function textFace(heading: boolean, weight: any = 400) {
  const numeric = weight === 'bold' ? 700 : weight === 'normal' ? 400 : Number(weight) || 400;
  const value = Math.max(400, Math.min(heading ? 800 : 700, Math.round(numeric / 100) * 100));
  return {
    fontFamily: (heading ? 'NyumbaManrope' : 'NyumbaDM') + value,
    fontWeight: 'normal' as const,
  };
}
