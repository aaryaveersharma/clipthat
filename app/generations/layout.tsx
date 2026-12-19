import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Generation History',
  robots: { index: false, follow: false },
};

export default function GenerationsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
