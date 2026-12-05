import { useEffect, useState } from 'react';
import { watchCredits } from './data';
import type { Strings } from './i18n';

export function CreditBalance({ uid, t }: { uid: string; t: Strings }) {
  const [balance, setBalance] = useState<number | 'loading' | 'unavailable'>('loading');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    setBalance('loading');
    return watchCredits(uid, setBalance, () => setBalance('unavailable'));
  }, [uid, attempt]);
  return <span role="status" className="credits" data-low={typeof balance === 'number' && balance < 20 || undefined} title={t.creditsHint}>
    {typeof balance === 'number' ? t.creditsLeft(balance) : balance === 'loading' ? t.balanceLoading :
      <button className="quiet" onClick={() => retry(n => n + 1)}>{t.balanceRetry}</button>}
  </span>;
}
