import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Your Videos',
  robots: { index: false, follow: false },
};

export default function YourVideosLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
