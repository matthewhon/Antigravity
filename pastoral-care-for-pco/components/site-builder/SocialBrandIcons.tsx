import React from 'react';
import type {
  FooterSocialStyle,
  SocialPlatformKey,
} from '../../types/siteBuilder';
import type { ResolvedSocialLink } from '../../shared/siteToolHelpers';

interface SocialBrandIconProps {
  platform: SocialPlatformKey | 'website' | string;
  size?: number;
  className?: string;
}

/**
 * Crisp inline SVG brand icons for all 12 church social/media channels + generic link.
 * Mirrors the exact SVG paths used by `church-sites/server.ts` for pixel-level parity.
 */
export const SocialBrandIcon: React.FC<SocialBrandIconProps> = ({
  platform,
  size = 18,
  className = '',
}) => {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'currentColor',
    'aria-hidden': true as const,
    className,
  };

  switch (platform) {
    case 'facebook':
      return (
        <svg {...common}>
          <path d="M13.5 21v-7.5h2.5l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H8v3h2.4V21h3.1z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect width="18" height="18" x="3" y="3" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'youtube':
      return (
        <svg {...common}>
          <path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5a2.7 2.7 0 0 0-1.9 1.9C2 8.9 2 12 2 12s0 3.1.4 4.8a2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9c.4-1.7.4-4.8.4-4.8s0-3.1-.4-4.8zM10 15.2V8.8L15.5 12 10 15.2z" />
        </svg>
      );
    case 'x':
      return (
        <svg {...common}>
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      );
    case 'tiktok':
      return (
        <svg {...common}>
          <path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5 2.59 2.59 0 0 1-2.6-2.59 2.59 2.59 0 0 1 2.6-2.59c.27 0 .54.04.79.12V9.66a5.7 5.7 0 0 0-.79-.05A5.68 5.68 0 0 0 4.18 15.3 5.68 5.68 0 0 0 9.86 21a5.68 5.68 0 0 0 5.68-5.68V9.01a7.3 7.3 0 0 0 4.28 1.38V7.3a4.3 4.3 0 0 1-3.22-1.48z" />
        </svg>
      );
    case 'threads':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 12a7 7 0 1 0-3.2 5.9" />
          <path d="M15.5 11.5c0-2-1.3-3.2-3.3-3.2-1.6 0-2.8.8-3.1 2" />
          <path d="M15.5 11.5c0 2.5-1.4 4.1-3.6 4.1-1.7 0-2.9-1-2.9-2.3 0-1.4 1.2-2.2 3-2.2 1.4 0 2.6.5 3.5 1.3 1 .9 1.6 2 1.6 3.2" />
        </svg>
      );
    case 'vimeo':
      return (
        <svg {...common}>
          <path d="M21.4 7.1c-.1 2.1-1.6 5-4.4 8.7-2.9 3.8-5.4 5.7-7.4 5.7-1.3 0-2.3-1.2-3.2-3.5l-1.7-6.3C4.1 9.4 3.4 8.2 2.6 8.2c-.2 0-.8.4-1.8 1.1L0 8.2c1.1-1 2.2-1.9 3.3-2.9 1.5-1.3 2.6-2 3.3-2.1 1.7-.2 2.8 1 3.2 3.6.4 2.8.7 4.5.9 5.2.5 2.3 1.1 3.4 1.7 3.4.5 0 1.2-.8 2.2-2.3 1-1.5 1.5-2.7 1.6-3.5.1-1.4-.4-2.1-1.6-2.1-.6 0-1.2.1-1.8.4 1.2-3.9 3.4-5.8 6.8-5.7 2.5.1 3.7 1.7 3.6 4.9z" />
        </svg>
      );
    case 'podcast':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
          <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
          <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
          <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />
        </svg>
      );
    case 'spotify':
      return (
        <svg {...common}>
          <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 14.4a.75.75 0 0 1-1 .25c-2.8-1.7-6.3-2.1-10.5-1.15a.75.75 0 1 1-.33-1.46c4.6-1.05 8.5-.6 11.6 1.3a.75.75 0 0 1 .23 1.06zm1.22-2.73a.94.94 0 0 1-1.28.3c-3.2-1.96-8.06-2.53-11.83-1.39a.94.94 0 0 1-.55-1.8c4.3-1.3 9.66-.67 13.35 1.6a.94.94 0 0 1 .31 1.29zm.11-2.84C14.1 8.55 7.77 8.34 4.1 9.45a1.12 1.12 0 1 1-.65-2.15c4.2-1.28 11.18-1.03 15.6 1.6a1.12 1.12 0 0 1-1.12 1.93z" />
        </svg>
      );
    case 'applePodcasts':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="11" r="2.2" fill="currentColor" />
          <path d="M10.4 15.2h3.2l-.7 5.8h-1.8l-.7-5.8z" fill="currentColor" />
          <path d="M7.8 14.4a5.4 5.4 0 1 1 8.4 0" />
          <path d="M5.2 17a8.8 8.8 0 1 1 13.6 0" />
        </svg>
      );
    case 'linkedin':
      return (
        <svg {...common}>
          <path d="M6.5 8.5a1.75 1.75 0 1 1 0-3.5 1.75 1.75 0 0 1 0 3.5zM5 10h3v9.5H5V10zm5 0h2.85v1.3h.04c.4-.75 1.38-1.55 2.84-1.55 3.04 0 3.6 2 3.6 4.6v5.15h-3v-4.56c0-1.09-.02-2.49-1.52-2.49-1.52 0-1.75 1.19-1.75 2.41v4.64h-3V10z" />
        </svg>
      );
    case 'churchApp':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect width="12" height="20" x="6" y="2" rx="2.5" />
          <path d="M12 18h.01" />
          <path d="M12 7v5" />
          <path d="M10 9h4" />
        </svg>
      );
    default:
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18" />
          <path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z" />
        </svg>
      );
  }
};

interface FooterSocialLinksRowProps {
  links: ResolvedSocialLink[];
  styleMode: FooterSocialStyle;
  className?: string;
  interactive?: boolean;
}

export const FooterSocialLinksRow: React.FC<FooterSocialLinksRowProps> = ({
  links,
  styleMode,
  className = '',
  interactive = true,
}) => {
  if (!links.length) return null;

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {links.map(item => {
        const isPill = styleMode === 'pills';
        const isBrand = styleMode === 'brand_circles';
        const isRounded = styleMode === 'icons_rounded';

        const shapeCls = isPill
          ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold bg-white/12 hover:bg-white/22 transition'
          : isBrand
          ? 'inline-flex items-center justify-center w-9 h-9 rounded-full text-white shadow-xs hover:scale-105 transition'
          : isRounded
          ? 'inline-flex items-center justify-center w-9 h-9 rounded-lg bg-white/12 hover:bg-white/22 transition'
          : 'inline-flex items-center justify-center w-9 h-9 rounded-full bg-white/12 hover:bg-white/22 transition';

        return (
          <a
            key={item.id}
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            title={item.label}
            aria-label={item.label}
            onClick={e => {
              if (!interactive) e.preventDefault();
            }}
            className={shapeCls}
            style={isBrand ? { background: item.brandGradient } : undefined}
          >
            <SocialBrandIcon platform={item.platform} size={isPill ? 14 : 16} />
            {isPill && <span>{item.shortLabel}</span>}
          </a>
        );
      })}
    </div>
  );
};
