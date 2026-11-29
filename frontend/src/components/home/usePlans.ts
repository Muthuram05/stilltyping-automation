import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { Plan } from '../../types';
import { FALLBACK_PLANS, orderPlans } from './fallbackPlans';

/** Public plan list. Starts with the static copy and swaps in the API's answer when it arrives. */
export function usePlans(): Plan[] {
  const [plans, setPlans] = useState<Plan[]>(FALLBACK_PLANS);

  useEffect(() => {
    let active = true;
    api
      .plans()
      .then((list) => {
        const ordered = orderPlans(list);
        if (active && ordered.length > 0) setPlans(ordered);
      })
      .catch(() => {
        // Keep the static plans: the page should never show an empty pricing section.
      });
    return () => {
      active = false;
    };
  }, []);

  return plans;
}
