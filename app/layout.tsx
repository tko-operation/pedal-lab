import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Pedal Lab — Anchor Pedals & Modulation Laboratory',
  description:
    'Pedal Lab: 50+ overdrive, distortion, fuzz, saturation, wavefolder and digital algorithms with LFO 1/2, dual Step Morphose sequencers, XY pad and a flexible modulation routing matrix.',
};

export const viewport: Viewport = {
  themeColor: '#0a0910',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
