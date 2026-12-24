import type { CSSProperties } from 'react';

export type ShelfTemplate = 'classic' | 'botanical' | 'soft_curved' | 'festive';
export type ShelfIntensity = 'subtle' | 'medium' | 'prominent';

export interface ShelfAppearance {
  enabled: boolean;
  template: ShelfTemplate;
  backgroundColor: string;
  backgroundImageUrl: string | null;
  backgroundFit: 'contain' | 'cover';
  primaryColor: string;
  secondaryColor: string;
  titleColor: string;
  subtitleColor: string;
  borderStyle: 'none' | 'soft' | 'solid';
  cornerRadius: number;
  intensity: ShelfIntensity;
}

export const DEFAULT_SHELF_APPEARANCE: ShelfAppearance = {
  enabled: false,
  template: 'classic',
  backgroundColor: '#f6fbf7',
  backgroundImageUrl: null,
  backgroundFit: 'contain',
  primaryColor: '#1f7a4a',
  secondaryColor: '#b8dfc7',
  titleColor: '#123524',
  subtitleColor: '#4b6357',
  borderStyle: 'soft',
  cornerRadius: 20,
  intensity: 'medium',
};

export const SHELF_TEMPLATES: Array<{ key: ShelfTemplate; label: string }> = [
  { key: 'classic', label: 'Classic Ornamental' },
  { key: 'botanical', label: 'Botanical' },
  { key: 'soft_curved', label: 'Soft Curved' },
  { key: 'festive', label: 'Festive' },
];

const intensityOpacity: Record<ShelfIntensity, number> = { subtle: 0.35, medium: 0.6, prominent: 0.9 };

function Deco({ template, primary, secondary, opacity }: { template: ShelfTemplate; primary: string; secondary: string; opacity: number }) {
  const common = { position: 'absolute' as const, inset: 0, width: '100%', height: '100%', opacity, pointerEvents: 'none' as const };
  if (template === 'classic') {
    return (
      <svg viewBox="0 0 1200 260" preserveAspectRatio="none" style={common} aria-hidden="true">
        <defs>
          <linearGradient id="g1" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={secondary} stopOpacity="0.55" />
            <stop offset="100%" stopColor={secondary} stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="1200" height="260" fill="url(#g1)" />
        <path d="M0 78 C120 20 240 20 360 58 C480 96 560 96 680 58 C800 20 920 20 1040 58 C1120 82 1160 82 1200 74" fill="none" stroke={primary} strokeWidth="3" />
        <path d="M0 96 C140 48 260 48 380 80 C500 112 560 112 700 76 C820 44 940 44 1080 78 C1140 96 1180 98 1200 92" fill="none" stroke={secondary} strokeWidth="2" />
        <g fill="none" stroke={primary} strokeWidth="2">
          <path d="M40 40 C70 10 110 10 140 40 C110 55 70 55 40 40 Z" /><path d="M90 40 L90 78" />
          <path d="M1160 40 C1130 10 1090 10 1060 40 C1090 55 1130 55 1160 40 Z" /><path d="M1110 40 L1110 78" />
        </g>
        <g fill={secondary}>
          <circle cx="300" cy="52" r="4" /><circle cx="600" cy="30" r="5" /><circle cx="900" cy="52" r="4" />
          <circle cx="450" cy="86" r="3" /><circle cx="750" cy="86" r="3" />
        </g>
        <path d="M0 258 L1200 258" stroke={secondary} strokeWidth="2" />
      </svg>
    );
  }
  if (template === 'botanical') {
    return (
      <svg viewBox="0 0 1200 260" preserveAspectRatio="none" style={common} aria-hidden="true">
        <g fill="none" stroke={primary} strokeWidth="2.2" strokeLinecap="round">
          <path d="M20 120 C80 70 140 60 210 78 C160 110 100 130 20 120 Z" fill={secondary} fillOpacity="0.35" />
          <path d="M1180 120 C1120 70 1060 60 990 78 C1040 110 1100 130 1180 120 Z" fill={secondary} fillOpacity="0.35" />
          <path d="M180 30 C240 10 320 18 360 50" /><path d="M1020 30 C960 10 880 18 840 50" />
          <path d="M470 34 C520 8 580 10 620 36 C570 52 520 54 470 34 Z" fill={secondary} fillOpacity="0.28" />
          <path d="M730 34 C680 8 620 10 580 36 C630 52 680 54 730 34 Z" fill={secondary} fillOpacity="0.28" />
        </g>
        <g stroke={primary} strokeWidth="1.8" fill={secondary} fillOpacity="0.25">
          {[[120,58],[260,90],[430,72],[600,18],[770,72],[940,90],[1080,58]].map(([x,y],i)=>(
            <g key={i}><ellipse cx={x} cy={y} rx="18" ry="8" transform={`rotate(${i%2?20:-20} ${x} ${y})`} /><line x1={x} y1={y+8} x2={x} y2={Number(y)+28} /></g>
          ))}
        </g>
        <path d="M0 250 C200 230 400 230 600 242 C800 254 1000 254 1200 238" fill="none" stroke={secondary} strokeWidth="2" />
      </svg>
    );
  }
  if (template === 'soft_curved') {
    return (
      <svg viewBox="0 0 1200 260" preserveAspectRatio="none" style={common} aria-hidden="true">
        <path d="M0 0 H1200 V120 C980 170 820 40 600 90 C380 140 220 150 0 90 Z" fill={secondary} fillOpacity="0.35" />
        <path d="M0 70 C180 110 320 110 520 70 C720 30 900 30 1200 86" fill="none" stroke={primary} strokeWidth="2.5" />
        <path d="M0 92 C200 130 340 130 540 92 C740 54 920 52 1200 104" fill="none" stroke={secondary} strokeWidth="2" />
        <circle cx="1040" cy="70" r="120" fill={secondary} fillOpacity="0.12" />
        <circle cx="160" cy="190" r="90" fill={primary} fillOpacity="0.06" />
        <g fill={primary} fillOpacity="0.18">{[[180,44],[360,74],[600,46],[840,74],[1020,44]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="5" />)}</g>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 1200 260" preserveAspectRatio="none" style={common} aria-hidden="true">
      <g stroke={primary} strokeWidth="2" fill={secondary} fillOpacity="0.25">
        <path d="M600 10 L618 40 L652 40 L624 60 L634 92 L600 72 L566 92 L576 60 L548 40 L582 40 Z" fill={primary} fillOpacity="0.18" />
        {[[140,60],[300,34],[460,58],[740,58],[900,34],[1060,60]].map(([x,y],i)=>(
          <path key={i} d={`M${x} ${Number(y)-14} L${Number(x)+8} ${y} L${Number(x)+24} ${y} L${Number(x)+10} ${Number(y)+10} L${Number(x)+14} ${Number(y)+26} L${x} ${Number(y)+16} L${Number(x)-14} ${Number(y)+26} L${Number(x)-10} ${Number(y)+10} L${Number(x)-24} ${y} L${Number(x)-8} ${y} Z`} />
        ))}
      </g>
      <path d="M0 90 C150 60 260 120 420 84 C560 52 660 52 780 84 C940 120 1050 60 1200 90" fill="none" stroke={primary} strokeWidth="2.5" />
      <path d="M0 110 C160 82 280 136 430 102 C570 72 650 72 770 102 C930 136 1040 82 1200 110" fill="none" stroke={secondary} strokeWidth="2" />
      <g fill={primary} fillOpacity="0.5">{[80,220,380,520,680,820,980,1120].map((x,i)=><circle key={x} cx={x} cy={i%2?108:96} r="3" />)}</g>
    </svg>
  );
}

export function shelfContainerStyle(a: ShelfAppearance): CSSProperties {
  const opacity = intensityOpacity[a.intensity] ?? 0.6;
  const border = a.borderStyle === 'solid'
    ? `1px solid ${a.primaryColor}33`
    : a.borderStyle === 'soft'
      ? `1px solid ${a.secondaryColor}88`
      : '1px solid transparent';
  return {
    backgroundColor: a.backgroundColor,
    border,
    borderRadius: a.cornerRadius,
    '--shelf-primary': a.primaryColor,
    '--shelf-secondary': a.secondaryColor,
    '--shelf-title': a.titleColor,
    '--shelf-subtitle': a.subtitleColor,
    '--shelf-decor-opacity': String(opacity),
  } as CSSProperties;
}

export function ShelfDecoration({ appearance }: { appearance: ShelfAppearance }) {
  const opacity = intensityOpacity[appearance.intensity] ?? 0.6;
  return <Deco template={appearance.template} primary={appearance.primaryColor} secondary={appearance.secondaryColor} opacity={opacity} />;
}
