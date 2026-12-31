import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { DEFAULT_SHELF_APPEARANCE, ShelfDecoration, shelfContainerStyle, type ShelfAppearance } from './shelfBackgrounds';

interface Props {
  appearance?: Partial<ShelfAppearance> | null;
  children: ReactNode;
  className?: string;
}

export default function ThemedShelfContainer({ appearance, children, className = '' }: Props) {
  const merged: ShelfAppearance = { ...DEFAULT_SHELF_APPEARANCE, ...(appearance || {}) };
  const hasCustomTitle = Boolean((appearance as any)?.titleColor);
  const hasCustomSubtitle = Boolean((appearance as any)?.subtitleColor);
  const titleStyle: CSSProperties = {
    ...(hasCustomTitle ? { ['--shelf-title' as any]: merged.titleColor } : {}),
    ...(hasCustomSubtitle ? { ['--shelf-subtitle' as any]: merged.subtitleColor } : {}),
  };

  if (!merged.enabled) {
    return <div className={`relative -mx-4 overflow-hidden px-4 pb-2 pt-4 sm:px-5 ${className}`} style={titleStyle}>{children}</div>;
  }

  const hasImage = Boolean(merged.backgroundImageUrl);
  const contain = hasImage && merged.backgroundFit !== 'cover';
  const [imageAspect, setImageAspect] = useState<number | null>(null);
  useEffect(() => {
    if (!merged.backgroundImageUrl) { setImageAspect(null); return; }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled && img.naturalWidth > 0 && img.naturalHeight > 0) {
        setImageAspect(img.naturalWidth / img.naturalHeight);
      }
    };
    img.src = merged.backgroundImageUrl;
    return () => { cancelled = true; };
  }, [merged.backgroundImageUrl]);
  const style = {
    ...shelfContainerStyle(merged),
    ...titleStyle,
    ...(imageAspect ? { ['--shelf-img-aspect' as any]: String(imageAspect) } : {}),
    borderRadius: 0,
  };

  return (
    <div className={`relative -mx-4 overflow-hidden px-4 pb-2 pt-4 sm:px-5 ${contain ? 'shelf-picture-contain' : ''} ${className}`} style={style}>
      <div className={`pointer-events-none absolute inset-0 ${hasImage ? 'hidden sm:block' : ''}`} aria-hidden="true">
        <ShelfDecoration appearance={merged} />
      </div>
      {hasImage && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 sm:hidden ${contain ? 'bg-[position:center_top]' : ''}`}
          style={{
            backgroundImage: `url(${merged.backgroundImageUrl})`,
            backgroundSize: contain ? 'contain' : 'cover',
            backgroundRepeat: 'no-repeat',
            ...(contain ? {} : { backgroundPosition: 'center' }),
          }}
        >
          <div className="absolute inset-0 bg-black/5" />
        </div>
      )}
      <div className="relative">{children}</div>
    </div>
  );
}
