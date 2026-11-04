import React from 'react';
export function PlanSettings({ subscription }: { subscription: any }) {
  if (!subscription) return null;
  return (
    <section className="panel admin-section">
      <span className="eyebrow">YOUR NYUMBA PLAN</span>
      <h2>{subscription.name}</h2>
      <p>
        {subscription.units_used} of {subscription.unit_limit ?? 'unlimited'} units used ·{' '}
        {subscription.ad_free ? 'Ad-free' : 'Freemium'}
      </p>
      {subscription.subscription_end && (
        <p className="muted">
          {subscription.in_grace ? 'Renewal grace period · ' : ''}Renewal date:{' '}
          {subscription.subscription_end}
        </p>
      )}
      {subscription.over_limit && (
        <p className="notice">
          Your saved units exceed this plan’s allowance. You can continue managing them and issuing
          receipts. Upgrade your plan before adding more units.
        </p>
      )}
      <div className="plan-grid">
        {subscription.plans.map((p: any) => (
          <article className="plan-card" key={p.name}>
            <h3>{p.name}</h3>
            <p>
              {p.unit_limit === null
                ? '100+ units · No upper unit limit'
                : `Up to ${p.unit_limit} units`}
            </p>
            <strong>{p.price}</strong>
            <p className="muted">
              {p.ad_free
                ? 'Full access, ad-free, with offline entry and later syncing.'
                : 'Receipts, property history and up to five units. Small ads will be introduced later.'}
            </p>
            {subscription.name === p.name && <span className="eyebrow">CURRENT PLAN</span>}
          </article>
        ))}
      </div>
      <p className="muted">
        Paid pricing and billing periods will be announced. The administrator manages plan
        activation. Receipts and saved records remain accessible if a subscription expires.
      </p>
    </section>
  );
}
// Reserved, invisible placement: no ad provider or tracking is loaded yet.
// This lives in the landlord workspace, outside receipt, tenant and admin views.
export function SponsorPlacement({ subscription }: { subscription: any }) {
  return subscription?.ads_eligible ? (
    <aside
      hidden
      className="sponsor-placement"
      data-ad-placement="landlord-footer"
      aria-label="Sponsored"
    />
  ) : null;
}
