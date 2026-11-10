import React, { useEffect, useRef, useState } from 'react';
import { ADSENSE_PUBLISHER, ADSENSE_SLOT, canShowAdSense } from './ads-policy';

export function AdSensePlacement({ subscription }: { subscription: any }) {
  const [online, setOnline] = useState(navigator.onLine);
  // No advertising request before the visitor has chosen to load Google advertising.
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  if (!canShowAdSense(subscription, navigator.userAgent, online)) return null;
  return (
    <aside className="panel nyumba-ad" aria-label="Advertisement">
      <div className="nyumba-ad-heading">
        <span className="eyebrow">ADVERTISEMENT</span>
        <a href="/privacy.html" target="_blank" rel="noopener noreferrer">
          Privacy
        </a>
        {allowed && (
          <button className="link" onClick={() => setAllowed(false)}>
            Hide ad
          </button>
        )}
      </div>
      {allowed ? (
        <GoogleBanner />
      ) : (
        <div className="nyumba-ad-choice">
          <p>
            Advertising supports Nyumba Free. Google and its partners may use cookies and device
            information to serve ads.
          </p>
          <button className="secondary" onClick={() => setAllowed(true)}>
            Allow ads
          </button>
        </div>
      )}
    </aside>
  );
}

function GoogleBanner() {
  const host = useRef<HTMLDivElement>(null);
  const [consentReady, setConsentReady] = useState(false);
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let stopped = false;
    const adWindow = window as typeof window & { googlefc?: any };
    const consent = (adWindow.googlefc = adWindow.googlefc || {});
    consent.callbackQueue = consent.callbackQueue || [];
    consent.callbackQueue.push({
      CONSENT_API_READY: () => {
        if (!stopped) setConsentReady(true);
      },
    });
    // Each mounted banner has a fresh element: route changes never re-use an initialized slot.
    const slot = document.createElement('ins');
    slot.className = 'adsbygoogle';
    slot.style.display = 'block';
    slot.style.height = '90px';
    slot.dataset.adClient = ADSENSE_PUBLISHER;
    slot.dataset.adSlot = ADSENSE_SLOT;
    slot.dataset.adFormat = 'horizontal';
    slot.dataset.fullWidthResponsive = 'false';
    node.appendChild(slot);
    const script = document.createElement('script');
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_PUBLISHER}`;
    script.onload = () => {
      if (stopped || !slot.isConnected) return;
      try {
        const adsWindow = window as typeof window & { adsbygoogle?: any[] };
        (adsWindow.adsbygoogle = adsWindow.adsbygoogle || []).push({});
      } catch {
        /* An unavailable ad must never interrupt record keeping. */
      }
    };
    node.appendChild(script);
    return () => {
      stopped = true;
      script.remove();
      slot.remove();
    };
  }, []);
  return (
    <>
      <div className="nyumba-ad-banner" ref={host} />
      {consentReady && (
        <button
          className="link"
          onClick={() => {
            const fc = (window as typeof window & { googlefc?: any }).googlefc;
            fc?.callbackQueue.push({ CONSENT_API_READY: () => fc.showRevocationMessage() });
          }}
        >
          Privacy and cookie settings
        </button>
      )}
    </>
  );
}
