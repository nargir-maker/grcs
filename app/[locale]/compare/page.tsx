// app/compare/page.tsx — «Σύγκριση με μέλος». The client part reads
// ?with=<memberId>, so it sits inside Suspense for static rendering.

import { Suspense } from 'react';
import CompareClient from './CompareClient';

export default function ComparePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0A1628]" />}>
      <CompareClient />
    </Suspense>
  );
}
