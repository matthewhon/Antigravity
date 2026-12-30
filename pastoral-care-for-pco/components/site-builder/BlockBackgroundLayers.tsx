import React from 'react';
import type { BlockBackgroundConfig } from '../../shared/siteToolHelpers';

interface BlockBackgroundLayersProps {
  bg: BlockBackgroundConfig;
  extraDarken?: boolean;
}

/**
 * Shared accessible background photo + contrast scrim layers.
 * Parent container must have `position: relative; overflow: hidden; isolation: isolate;`
 * and foreground content should have `position: relative; z-index: 10;`.
 */
export const BlockBackgroundLayers: React.FC<BlockBackgroundLayersProps> = ({ bg, extraDarken }) => {
  const objectPosition =
    bg.objectPosition === 'top'
      ? 'center top'
      : bg.objectPosition === 'bottom'
      ? 'center bottom'
      : 'center center';

  return (
    <>
      <img
        src={bg.imageUrl}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
        style={{ objectPosition, zIndex: 0 }}
      />
      {bg.overlay === 'brand' ? (
        <>
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{ background: 'var(--site-primary)', opacity: bg.opacity, zIndex: 1 }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background: extraDarken
                ? 'linear-gradient(180deg, rgba(127,29,29,0.55) 0%, rgba(15,23,42,0.55) 100%)'
                : 'linear-gradient(180deg, rgba(15,23,42,0.14) 0%, rgba(15,23,42,0.34) 100%)',
              zIndex: 1,
            }}
          />
        </>
      ) : bg.overlay === 'light' ? (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background: '#ffffff',
            opacity: bg.opacity,
            zIndex: 1,
          }}
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background: extraDarken
              ? 'linear-gradient(180deg, rgba(127,29,29,0.88) 0%, rgba(15,23,42,0.94) 100%)'
              : 'linear-gradient(180deg, rgba(15,23,42,0.82) 0%, rgba(15,23,42,0.96) 100%)',
            opacity: bg.opacity,
            zIndex: 1,
          }}
        />
      )}
    </>
  );
};
