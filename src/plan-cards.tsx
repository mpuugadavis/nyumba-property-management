import React from 'react';
import { ArrowUpRight, Check, Infinity, ShieldCheck } from 'lucide-react';
import './plan-cards.css';
type Row = Record<string, any>;
const money = (n: number) => 'UGX ' + new Intl.NumberFormat('en-UG').format(n);
export function PlanCards({
  plans,
  cycle,
  founding,
  standardPrice,
  currentPlan,
  onChoose,
  disabled = false,
  preview = false,
}: {
  plans: Row[];
  cycle: string;
  founding: Row;
  standardPrice?: number | null;
  currentPlan?: string;
  onChoose?: (p: Row, kind: string) => void;
  disabled?: boolean;
  preview?: boolean;
}) {
  const lifetime = plans.find((p) => p.name === 'Nyumba Lifetime');
  const canLifetime = founding.remaining > 0 || (founding.issued >= 30 && !!standardPrice);
  function action(p: Row, isLifetime = false) {
    const current = currentPlan === p.name,
      free = p.name === 'Nyumba Free';
    if (current && (free || isLifetime))
      return (
        <span className="pricing-current">
          <Check size={14} /> Current plan
        </span>
      );
    if (free && onChoose) return null;
    if (currentPlan === 'Nyumba Lifetime') return null;
    const closed = isLifetime && !canLifetime;
    const label = closed
      ? 'Currently unavailable'
      : current
        ? preview
          ? 'Preview renewal'
          : 'Renew plan'
        : onChoose
          ? preview
            ? 'Preview checkout'
            : 'Choose ' + p.name.replace('Nyumba ', '')
          : free
            ? 'Start with Free'
            : 'Explore ' + p.name.replace('Nyumba ', '');
    return onChoose ? (
      <button
        className={'pricing-action ' + (isLifetime ? 'pricing-action-light' : '')}
        disabled={disabled || closed}
        onClick={() => onChoose(p, isLifetime ? 'lifetime' : 'subscription')}
      >
        {label}
        <ArrowUpRight size={16} />
      </button>
    ) : closed ? (
      <span className="pricing-closed">Founding offer fully allocated</span>
    ) : (
      <a
        className={'pricing-action ' + (isLifetime ? 'pricing-action-light' : '')}
        href={free ? '/?view=register' : '/?view=login'}
      >
        {label}
        <ArrowUpRight size={16} />
      </a>
    );
  }
  return (
    <div className="pricing-comparison">
      <div className="pricing-cards">
        {plans
          .filter((p) => p.name !== 'Nyumba Lifetime')
          .map((p, i) => {
            const free = p.name === 'Nyumba Free',
              current = p.name === currentPlan;
            return (
              <article key={p.name} className={'pricing-card' + (current ? ' is-current' : '')}>
                <div className="pricing-card-top">
                  <span className="pricing-label">
                    {['THE ESSENTIALS', 'ROOM TO GROW', 'FOR LARGER ESTATES'][i]}
                  </span>
                  {current && <span className="pricing-dot" aria-label="Current plan" />}
                </div>
                <h3>{p.name}</h3>
                <p className="pricing-unit-limit">
                  {p.unit_limit === null ? (
                    <>
                      <Infinity size={17} /> Unlimited rental units
                    </>
                  ) : (
                    `Up to ${p.unit_limit} active units`
                  )}
                </p>
                <div className="pricing-price">
                  <strong>
                    {money(free ? 0 : cycle === 'annual' ? p.annual_price : p.monthly_price)}
                  </strong>
                  <span>{free ? 'forever' : cycle === 'annual' ? 'per year' : 'per month'}</span>
                </div>
                <ul>
                  <li>
                    <Check />
                    Tenant and property records
                  </li>
                  <li>
                    <Check />
                    Cash rent records & receipts
                  </li>
                  <li>
                    <Check />
                    Financial history & reports
                  </li>
                  {p.tenant_portal && (
                    <li>
                      <Check />
                      Private tenant portal
                    </li>
                  )}
                  {p.offline_enabled && (
                    <li>
                      <Check />
                      Offline entry & later syncing
                    </li>
                  )}
                  <li>
                    <Check />
                    {p.monthly_sms
                      ? p.monthly_sms + ' monthly SMS allowance'
                      : 'Optional SMS top-ups'}
                  </li>
                  <li>
                    <Check />
                    {p.ad_free ? 'No advertisements' : 'Limited dashboard advertisements'}
                  </li>
                </ul>
                {current && !free && (
                  <span className="pricing-current">
                    <Check size={14} /> Current plan
                  </span>
                )}
                {action(p)}
              </article>
            );
          })}
      </div>
      {lifetime && (
        <article className="pricing-lifetime">
          <div className="pricing-lifetime-copy">
            <span className="pricing-label">
              <ShieldCheck size={16} /> THE FOUNDING OFFER
            </span>
            <h3>Nyumba Lifetime</h3>
            <p>One purchase. A lasting place for your records.</p>
            <ul>
              <li>
                <Check />
                Unlimited units
              </li>
              <li>
                <Check />
                Offline access
              </li>
              <li>
                <Check />
                Tenant portal
              </li>
              <li>
                <Check />
                Purchased SMS credits required
              </li>
              <li>
                <Check />
                Ad-free
              </li>
            </ul>
            <small>
              {founding.remaining > 0
                ? `${founding.remaining} of 30 founding licenses available. Reserved checkouts temporarily reduce availability.`
                : founding.issued < 30
                  ? 'Founding slots are temporarily reserved. Check again after pending checkouts finish.'
                  : standardPrice
                    ? 'Standard Lifetime pricing applies.'
                    : 'The founding allocation is full. New purchases are closed until standard pricing is set.'}
            </small>
          </div>
          <div className="pricing-lifetime-price">
            <strong>
              {money(
                founding.remaining > 0
                  ? lifetime.one_time_price
                  : standardPrice || lifetime.one_time_price,
              )}
            </strong>
            <span>One-time software purchase</span>
            <p>
              No subscription renewal. 3 GB included document storage. Core maintenance and updates
              remain included; optional new modules may cost extra.
            </p>
            {action(lifetime, true)}
          </div>
        </article>
      )}
    </div>
  );
}
