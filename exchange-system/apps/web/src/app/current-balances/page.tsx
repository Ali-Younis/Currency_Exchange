'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Current Balances is replaced by The Safe.
export default function CurrentBalancesPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/balances');
  }, [router]);
  return null;
}
