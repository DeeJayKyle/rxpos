import { showDate } from '../showdate.ts';
// The FEFO expiry traffic light (src/fefo.ts expiryLevel): green more than 6 months away, amber 3–6 months,
// stronger amber under 3 months, red when expired (blocked from sale).
const TEXT: Record<string, any> = { ok: 'Exp', soon: 'Exp', short: 'Exp', expired: 'Expired' };
const shortDate = (iso: any) => { const [y, m] = String(iso).split('-'); return m && y ? `${m}/${y.slice(2)}` : iso; };

export function FefoPill({ level, expiry, days }: any) {
  if (!level) return null;
  const label = level === 'expired' ? 'Expired · blocked' : days != null && level !== 'ok' ? `Exp ${days}d` : `${TEXT[level]} ${shortDate(expiry)}`;
  return <span className={'fefo-pill fefo-' + level} title={level === 'expired' ? `Expired ${showDate(expiry)}: not sold` : `Expires ${showDate(expiry)}`}>{label}</span>;
}
