import React, { useEffect, useState } from 'react';
const words: Record<string, string> = {
  'Share receipt PDF': 'Gabana lisiiti ya PDF',
  'Share PDF on WhatsApp': 'Gabana PDF ku WhatsApp',
  'Preparing PDF…': 'PDF etegeekebwa…',
  Overview: 'Okulambika',
  Properties: 'Ebizimbe',
  Tenants: 'Abapangisa',
  'Rent records': 'Ebiwandiiko by’obupangisa',
  Receipts: 'Lisiiti',
  Reports: 'Alipoota',
  Settings: 'Enteekateeka',
  'Plans & Billing': 'Enteekateeka n’okusasula',
  'Sign out': 'Fuluma',
  'Add property': 'Yongera ekizimbe',
  'Add tenant': 'Yongera omupangisa',
  'Add unit': 'Yongera ekisenge',
  'Record rent received': 'Wandiika ssente z’obupangisa ezifuniddwa',
  'Property name': 'Erinnya ly’ekizimbe',
  District: 'Disitulikiti',
  'Property type': 'Ekika ky’ekizimbe',
  'Physical address / area': 'Endagiriro / ekitundu',
  'Number of units': 'Omuwendo gw’ebisenge',
  'First unit number': 'Ennamba y’ekisenge esisooka',
  'Number of digits': 'Omuwendo gwa digiti',
  'Unit prefix (optional)': 'Ennukuta ezisooka ku nnamba (si kya buwaze)',
  'Single room monthly rent (UGX)': 'Ssente z’ekisenge ekimu buli mwezi (UGX)',
  'Double room monthly rent (UGX)': 'Ssente z’ebisenge bibiri buli mwezi (UGX)',
  'Room type': 'Ekika ky’ekisenge',
  'Single room': 'Ekisenge kimu',
  'Double room': 'Ebisenge bibiri',
  'Save property': 'Tereka ekizimbe',
  'Save unit': 'Tereka ekisenge',
  'Save tenant': 'Tereka omupangisa',
  'Full legal name': 'Amannya gonna amatuufu',
  Telephone: 'Essimu',
  'Tenant name': 'Erinnya ly’omupangisa',
  Property: 'Ekizimbe',
  Tenant: 'Omupangisa',
  'Unit / room number': 'Ennamba y’ekisenge',
  'Reference rental rate (UGX)': 'Ssente z’obupangisa ezitegekeddwa (UGX)',
  'Amount already received (UGX)': 'Ssente ezamaze okufunibwa (UGX)',
  'Actual payment date': 'Olunaku ssente lwe zaasasulibwa',
  'Notes (optional)': 'Eby’okwongerako (si bya buwaze)',
  'Period paid for — from': 'Ekiseera ekisasuliddwa — okuva',
  'Period ends on': 'Ekiseera kikoma nga',
  'Preview rent record': 'Laba ekiwandiiko nga tonnatereka',
  'Review the rent received': 'Kebera ssente z’obupangisa ezifuniddwa',
  'Save rent record': 'Tereka ekiwandiiko ky’obupangisa',
  'Cash received': 'Ssente enkalu ezifuniddwa',
  'Balance for the selected period': 'Ebbanja ly’ekiseera ekirondeddwa',
  'Advance credit': 'Ssente ezisasuliddwa nga bukyali',
  'Monthly rent': 'Obupangisa buli mwezi',
  'Months covered': 'Emyezi egisasuliddwa',
  'Calculate months and end date automatically':
    'Bala emyezi n’olunaku olukoma mu ngeri ey’otomatiki',
  'Edit details': 'Kyusa ebikwata ku kiwandiiko',
  'Account details': 'Ebikwata ku akawunti',
  'Save profile': 'Tereka ebikukwatako',
  'Your full name': 'Amannya go gonna',
  'Emergency contact name': 'Erinnya ly’omuntu ow’okuyita mu buzibu',
  'Emergency telephone': 'Essimu ey’okuyita mu buzibu',
  'Assign tenancy': 'Teekawo obupangisa',
  'Create tenancy': 'Tereka obupangisa',
  'Select property': 'Londa ekizimbe',
  'Select tenant': 'Londa omupangisa',
  'Edit tenant': 'Kyusa ebikwata ku mupangisa',
  'Outstanding rent': 'Ebbanja ly’obupangisa',
  'Change rent': 'Kyusa ssente z’obupangisa',
  'Download PDF': 'Wanula PDF',
  'Print / Save PDF': 'Kuba / Tereka PDF',
  Close: 'Ggalawo',
  Cancel: 'Sazaamu',
  Search: 'Noonya',
  Back: 'Ddayo',
  'Send PDF on WhatsApp': 'Weereza PDF ku WhatsApp',
  'Private documents': 'Ebiwandiiko eby’ekyama',
  'Upload document': 'Teeka ekiwandiiko',
  Delete: 'Gyawo',
  Download: 'Wanula',
  Language: 'Olulimi',
  Appearance: 'Endabika',
  Light: 'Ekitangaala',
  Dark: 'Enzikiza',
  English: 'Olungereza',
  Luganda: 'Luganda',
  'Settings saved on this device.': 'Enteekateeka ziterekeddwa ku kyuma kino.',
};
Object.assign(words, {
  Notifications: 'Obubaka',
  'My properties': 'Ebizimbe byange',
  'Landlord workspace': 'Ekifo kya nnannyini nnyumba',
  MANAGE: 'Dukanya',
  Landlord: 'Nnannyini nnyumba',
  'Your properties': 'Ebizimbe byo',
  'Rent received': 'Obupangisa obufuniddwa',
  Occupancy: 'Ebipangisiddwa',
  'Your properties, at a glance.': 'Ebizimbe byo mu bufunze.',
  'Good places. Well managed.': 'Ebizimbe ebirungi ebiddukanyizibwa obulungi.',
  'The people who call it home.': 'Abantu abasulamu.',
  'Every shilling accounted for.': 'Buli siringi ewandiikiddwa.',
  'A record you can rely on.': 'Ekiwandiiko ky’osobola okwesiga.',
  'Clarity behind the numbers.': 'Tegeera ebiri mu miwendo.',
  'Stay one step ahead.': 'Tegeka nga bukyali.',
  'Your Nyumba account.': 'Akawunti yo eya Nyumba.',
  'View all': 'Laba byonna',
  'View receipt': 'Laba lisiiti',
  'Recent rent records': 'Ebiwandiiko by’obupangisa ebipya',
  'View all records': 'Laba ebiwandiiko byonna',
  'Tenant / unit': 'Omupangisa / ekisenge',
  'Payment date': 'Olunaku lw’okusasula',
  Method: 'Engeri',
  Recorded: 'Biwandiikiddwa',
  'About Nyumba': 'Ebikwata ku Nyumba',
  'Upcoming rent periods': 'Ebiseera by’obupangisa ebiddako',
  'Manual sharing': 'Obubaka busindikibwa ggwe',
  'Your records': 'Ebiwandiiko byo',
  'Export my account data': 'Wanula ebikwata ku akawunti yange',
  'Privacy and security': 'Eby’ekyama n’obukuumi',
  'Receipts always use English.': 'Lisiiti ziba mu Lungereza bulijjo.',
  'Edit property': 'Kyusa ebikwata ku kizimbe',
  'Email address': 'Endagiriro ya email',
  Password: 'Ekigambo ekyekyama',
  'Confirm password': 'Ddamu ekigambo ekyekyama',
  'Current password': 'Ekigambo ekyekyama ekiriwo',
  'New password': 'Ekigambo ekyekyama ekipya',
  'Billing start date': 'Olunaku okubala obupangisa lwe kutandika',
  'Move-in date': 'Olunaku lw’okuyingira',
  'Move-out / end date': 'Olunaku lw’okuvaamu / okukoma',
  'Effective billing date': 'Olunaku ssente empya lwe zitandika',
  'New rent per billing period (UGX)': 'Ssente empya buli kiseera (UGX)',
  'Rent frequency': 'Obudde bw’okusasula obupangisa',
  'Rent per full period (UGX)': 'Ssente z’ekiseera kyonna (UGX)',
  'Rental unit': 'Ekisenge ekipangisibwa',
  Notes: 'Eby’okwongerako',
  'Reason for correction': 'Ensonga y’okutereeza',
  'Correct amount received (UGX)': 'Ssente entuufu ezifuniddwa (UGX)',
  'Save corrected record': 'Tereka ekiwandiiko ekitereezeddwa',
  Monthly: 'Buli mwezi',
  Residential: 'Ez’okusulamu',
  Commercial: 'Ez’obusuubuzi',
  'Mixed use': 'Ez’emirimu egy’enjawulo',
  'Sign in': 'Yingira',
  'Create account': 'Ggulawo akawunti',
  'Account security': 'Obukuumi bwa akawunti',
  'Change password': 'Kyusa ekigambo ekyekyama',
  'Save changes': 'Tereka enkyukakyuka',
  'Start date': 'Olunaku olusooka',
  'End date': 'Olunaku olukoma',
  'All properties': 'Ebizimbe byonna',
  'All tenants': 'Abapangisa bonna',
  'Total received': 'Ssente zonna ezifuniddwa',
  'Export CSV': 'Wanula CSV',
  'Download CSV': 'Wanula CSV',
  'Grouped by': 'Biteekeddwa mu bibinja bya',
  Date: 'Olunaku',
  Amount: 'Ssente',
  Balance: 'Ebbanja',
  Status: 'Embeera',
  'Edit unit': 'Kyusa ekisenge',
  'Select unit': 'Londa ekisenge',
  'No results': 'Tewali bizuuliddwa',
  'Saving…': 'Kitereka…',
  'Saved to your properties.': 'Kiterekeddwa mu biwandiiko byo.',
  'Profile updated.': 'Ebikukwatako bikyusiddwa.',
  'Request failed': 'Kigaanyi. Gezaako nate.',
});
let language = localStorage.getItem('nyumba-language') || 'en';
export const t = (text: string): string => (language === 'lg' ? words[text] || text : text);
export function usePreferences() {
  const [, update] = useState(0);
  useEffect(() => {
    const apply = () => {
      language = localStorage.getItem('nyumba-language') || 'en';
      document.documentElement.dataset.theme = localStorage.getItem('nyumba-theme') || 'light';
      document.documentElement.lang = language;
      update((v) => v + 1);
    };
    apply();
    window.addEventListener('nyumba-preferences', apply);
    return () => window.removeEventListener('nyumba-preferences', apply);
  }, []);
}
export function Preferences() {
  usePreferences();
  const save = (key: string, value: string) => {
    localStorage.setItem(key, value);
    window.dispatchEvent(new Event('nyumba-preferences'));
  };
  return (
    <section className="panel report-panel preferences">
      <h2>{t('Settings')}</h2>
      <div className="form-grid">
        <label className="field">
          {t('Language')}
          <select value={language} onChange={(e) => save('nyumba-language', e.target.value)}>
            <option value="en">English</option>
            <option value="lg">Luganda</option>
          </select>
        </label>
        <label className="field">
          {t('Appearance')}
          <select
            value={localStorage.getItem('nyumba-theme') || 'light'}
            onChange={(e) => save('nyumba-theme', e.target.value)}
          >
            <option value="light">{t('Light')}</option>
            <option value="dark">{t('Dark')}</option>
          </select>
        </label>
      </div>
      <p className="small muted">
        {t('Settings saved on this device.')} {t('Receipts always use English.')}
      </p>
    </section>
  );
}
export function ReceiptDelivery({ receipt }: any) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <section className="delivery-panel">
      <h3>{t('Share receipt PDF')}</h3>
      <p className="small muted">
        Choose WhatsApp, select the tenant, then tap Send. This uses your own WhatsApp account
        without API messaging charges; normal internet/data costs apply.
      </p>
      <button
        className="secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMessage('');
          try {
            if (/NyumbaAndroid\/1/.test(navigator.userAgent)) {
              window.location.assign('/api/receipts/' + receipt.id + '/pdf');
              return;
            }
            const response = await fetch('/api/receipts/' + receipt.id + '/pdf');
            if (!response.ok) throw new Error('Unable to download the receipt. Please try again.');
            const file = new File([await response.blob()], receipt.number + '.pdf', {
              type: 'application/pdf',
            });
            if (!navigator.canShare?.({ files: [file] })) {
              setMessage(
                'File sharing is unavailable on this device. Download the PDF below, open WhatsApp and attach it to the tenant’s chat.',
              );
              return;
            }
            await navigator.share({ files: [file], title: 'Receipt ' + receipt.number });
            setMessage(
              'Sharing completed or closed. Check the tenant’s WhatsApp chat to confirm the PDF was sent.',
            );
          } catch (error: any) {
            if (error.name !== 'AbortError')
              setMessage(
                error.message ||
                  'Sharing could not open. Download the PDF and attach it in WhatsApp.',
              );
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? t('Preparing PDF…') : t('Share PDF on WhatsApp')}
      </button>
      <a
        className="secondary"
        href={'/api/receipts/' + receipt.id + '/pdf'}
        download={receipt.number + '.pdf'}
      >
        {t('Download PDF')}
      </a>
      <p className="small muted">
        If WhatsApp does not appear in your device’s share options, download the PDF and attach it
        manually. Nyumba cannot select the recipient or confirm delivery.
      </p>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
export function TenantDocuments({ tenant, request, available, canUpload = true }: any) {
  const [open, setOpen] = useState(false);
  const [docs, setDocs] = useState<any[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const r = await request(`tenants/${tenant.id}/documents`);
    setDocs(Array.isArray(r) ? r : r.documents || []);
  };
  return (
    <div className="private-documents">
      <button
        className="link"
        onClick={async () => {
          setOpen(!open);
          if (!open && available)
            try {
              await load();
            } catch (e: any) {
              setMessage(e.message);
            }
        }}
      >
        {t('Private documents')}
      </button>
      {open && (
        <div>
          <p className="small muted">
            Collect identification only with the tenant’s permission for tenancy verification. It
            never appears on receipts.
          </p>
          {!available ? (
            <p className="info">
              Private document storage is temporarily unavailable. Please contact your
              administrator.
            </p>
          ) : (
            <>
              {canUpload ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const file = (form.elements.namedItem('document') as HTMLInputElement)
                      .files?.[0];
                    if (!file) return;
                    if (
                      !['image/jpeg', 'image/png', 'application/pdf'].includes(file.type) ||
                      file.size > 5 * 1024 * 1024
                    ) {
                      setMessage('Choose a JPG, PNG or PDF no larger than 5 MB.');
                      return;
                    }
                    setBusy(true);
                    setMessage('');
                    try {
                      const content = await new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(String(reader.result).split(',')[1]);
                        reader.onerror = () => reject(new Error('Unable to read document.'));
                        reader.readAsDataURL(file);
                      });
                      await request(`tenants/${tenant.id}/documents`, {
                        name: file.name,
                        content_type: file.type,
                        content_base64: content,
                        kind: (form.elements.namedItem('kind') as HTMLSelectElement).value,
                        consent: true,
                      });
                      form.reset();
                      await load();
                      setMessage('Document stored privately.');
                    } catch (e: any) {
                      setMessage(e.message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <label className="field">
                    Document type
                    <select name="kind">
                      <option value="id_front">ID front</option>
                      <option value="id_back">ID back</option>
                      <option value="tenant_photo">Tenant photo</option>
                      <option value="tenancy_document">Tenancy document</option>
                    </select>
                  </label>
                  <input
                    name="document"
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    required
                  />
                  <label className="check-field">
                    <input type="checkbox" required />
                    The tenant consents to this identification being stored for tenancy
                    verification.
                  </label>
                  <button className="secondary" disabled={busy}>
                    {t('Upload document')}
                  </button>
                </form>
              ) : (
                <p className="small muted">Restore this tenant before uploading new documents.</p>
              )}
              {docs.map((d) => (
                <div className="document-row" key={d.id}>
                  <a href={`/api/documents/${d.id}`} target="_blank" rel="noreferrer">
                    {d.name || d.original_name || 'Document'}
                  </a>
                  <button
                    className="link"
                    disabled={busy}
                    onClick={async () => {
                      if (!confirm('Delete this private document?')) return;
                      setBusy(true);
                      try {
                        await request(`documents/${d.id}`, {}, 'DELETE');
                        await load();
                      } catch (e: any) {
                        setMessage(e.message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {t('Delete')}
                  </button>
                </div>
              ))}
            </>
          )}
          {message && <p role="status">{message}</p>}
        </div>
      )}
    </div>
  );
}
