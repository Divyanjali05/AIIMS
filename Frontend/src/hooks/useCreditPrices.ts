import { useEffect, useState } from 'react';
import { apiClient } from '../api/client';

export interface CreditPrices {
  clarity: number;
  focus: number;
}

/**
 * Submission prices from the server, so the text always matches what is really charged.
 * Null until they are loaded.
 */
export function useCreditPrices(): CreditPrices | null {
  const [prices, setPrices] = useState<CreditPrices | null>(null);

  useEffect(() => {
    let isMounted = true;
    apiClient
      .getCreditCosts()
      .then((res) => {
        const clarity = res?.costs?.clarityTaskCompletion?.cost;
        const focus = res?.costs?.focusChallenge?.cost;
        if (isMounted && typeof clarity === 'number' && typeof focus === 'number') {
          setPrices({ clarity, focus });
        }
      })
      .catch((err) => console.warn('Credit prices are unavailable:', err));
    return () => {
      isMounted = false;
    };
  }, []);

  return prices;
}

/** "costs 15 AC" or, when the modules differ, "costs 15 AC in Clarity and 25 AC in Focus". */
export const describeSubmissionPrice = (prices: CreditPrices | null): string => {
  if (!prices) return 'costs the amount shown before you submit';
  return prices.clarity === prices.focus
    ? `costs ${prices.clarity} AC`
    : `costs ${prices.clarity} AC in Clarity and ${prices.focus} AC in Focus`;
};
