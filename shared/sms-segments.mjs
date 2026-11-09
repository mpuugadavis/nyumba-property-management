export function smsSegments(text) {
  if (typeof text !== 'string' || !text.length || text.length > 1600)
    throw new Error('Use a message of 1 to 1600 characters');
  const basic =
    '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
  const extra = '^{}\\[~]|€\f';
  let units = 0,
    gsm = true;
  for (const char of text) {
    if (basic.includes(char)) units++;
    else if (extra.includes(char)) units += 2;
    else {
      gsm = false;
      break;
    }
  }
  return gsm
    ? units <= 160
      ? 1
      : Math.ceil(units / 153)
    : text.length <= 70
      ? 1
      : Math.ceil(text.length / 67);
}
