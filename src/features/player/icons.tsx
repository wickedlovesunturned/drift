/** Icons from Iconoir (MIT, https://iconoir.com). */

import type { ReactNode } from "react";

type IconProps = { size?: number; className?: string };

function Svg({
  size = 18,
  className,
  children,
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {children}
    </svg>
  );
}

export function IconShuffle({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M22 7c-3 0-8.5 0-10.5 5.5S5 18 2 18" />
      <path d="m20 5l2 2l-2 2m2 9c-3 0-8.5 0-10.5-5.5S5 7 2 7" />
      <path d="m20 20l2-2l-2-2" />
    </Svg>
  );
}

export function IconPrev({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M6 7v10" />
      <path
        d="M17.028 5.267a.6.6 0 0 1 .972.471v12.524a.6.6 0 0 1-.972.47l-7.931-6.261a.6.6 0 0 1 0-.942z"
        fill="currentColor"
      />
    </Svg>
  );
}

export function IconNext({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M18 7v10" />
      <path
        d="M6.972 5.267A.6.6 0 0 0 6 5.738v12.524a.6.6 0 0 0 .972.47l7.931-6.261a.6.6 0 0 0 0-.942z"
        fill="currentColor"
      />
    </Svg>
  );
}

export function IconPlay({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path
        d="M6.906 4.537A.6.6 0 0 0 6 5.053v13.894a.6.6 0 0 0 .906.516l11.723-6.947a.6.6 0 0 0 0-1.032z"
        fill="currentColor"
      />
    </Svg>
  );
}

export function IconPause({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path
        d="M6 18.4V5.6a.6.6 0 0 1 .6-.6h2.8a.6.6 0 0 1 .6.6v12.8a.6.6 0 0 1-.6.6H6.6a.6.6 0 0 1-.6-.6Zm8 0V5.6a.6.6 0 0 1 .6-.6h2.8a.6.6 0 0 1 .6.6v12.8a.6.6 0 0 1-.6.6h-2.8a.6.6 0 0 1-.6-.6Z"
        fill="currentColor"
      />
    </Svg>
  );
}

export function IconRepeat({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M17 17H8c-1.667 0-5-1-5-5s3.333-5 5-5h8c1.667 0 5 1 5 5c0 1.494-.465 2.57-1.135 3.331" />
      <path d="M14.5 14.5L17 17l-2.5 2.5" />
    </Svg>
  );
}

export function IconVolume({ size, level }: IconProps & { level: number }) {
  const body =
    "M2 13.857v-3.714a2 2 0 0 1 2-2h2.9a1 1 0 0 0 .55-.165l6-3.956a1 1 0 0 1 1.55.835v14.286a1 1 0 0 1-1.55.835l-6-3.956a1 1 0 0 0-.55-.165H4a2 2 0 0 1-2-2Z";
  if (level <= 0) {
    return (
      <Svg size={size}>
        <path d={body} />
        <path d="m18 14l2-2m2-2l-2 2m0 0l-2-2m2 2l2 2" />
      </Svg>
    );
  }
  return (
    <Svg size={size}>
      <path d={body} />
      <path d="M17.5 8.5S19 10 19 12s-1.5 3.5-1.5 3.5" />
      <path d="M20.5 5.5S23 8 23 12s-2.5 6.5-2.5 6.5" opacity={level > 0.5 ? 1 : 0.3} />
    </Svg>
  );
}

export function IconQueue({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M2 11h14M2 17h11M2 5h18" />
      <path d="M20 18.5a1.5 1.5 0 1 1-3 0a1.5 1.5 0 0 1 3 0Zm0 0v-7.9a.6.6 0 0 1 .6-.6H22" />
    </Svg>
  );
}

export function IconLyrics({ size }: IconProps) {
  return (
    <Svg size={size}>
      <rect width="6" height="12" x="9" y="2" rx="3" />
      <path d="M5 10v1a7 7 0 0 0 7 7v0a7 7 0 0 0 7-7v-1m-7 8v4m0 0H9m3 0h3" />
    </Svg>
  );
}

export function IconClock({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M12 6v6h6" />
      <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2S2 6.477 2 12s4.477 10 10 10" />
    </Svg>
  );
}

export function IconDevice({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="m12 16.01l.01-.011" />
      <path d="M7 19.4V4.6a.6.6 0 0 1 .6-.6h8.8a.6.6 0 0 1 .6.6v14.8a.6.6 0 0 1-.6.6H7.6a.6.6 0 0 1-.6-.6Z" />
    </Svg>
  );
}

export function IconCollapse({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="m20 20l-5-5m0 0v4m0-4h4M4 20l5-5m0 0v4m0-4H5M20 4l-5 5m0 0V5m0 4h4M4 4l5 5m0 0V5m0 4H5" />
    </Svg>
  );
}

const HEART =
  "M22 8.862a5.95 5.95 0 0 1-1.654 4.13c-2.441 2.531-4.809 5.17-7.34 7.608c-.581.55-1.502.53-2.057-.045l-7.295-7.562c-2.205-2.286-2.205-5.976 0-8.261a5.58 5.58 0 0 1 8.08 0l.266.274l.265-.274A5.6 5.6 0 0 1 16.305 3c1.52 0 2.973.624 4.04 1.732A5.95 5.95 0 0 1 22 8.862Z";

export function IconStar({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d={HEART} />
    </Svg>
  );
}

export function IconStarFilled({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d={HEART} fill="currentColor" />
    </Svg>
  );
}

export const IconHeart = IconStar;

export function IconMore({ size }: IconProps) {
  return (
    <Svg size={size}>
      <circle cx="5" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconClose({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M6.758 17.243L12.001 12m5.243-5.243L12 12m0 0L6.758 6.757M12.001 12l5.243 5.243" />
    </Svg>
  );
}

export function IconPlus({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M6 12h6m6 0h-6m0 0V6m0 6v6" />
    </Svg>
  );
}

export function IconChevronLeft({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="m15 6l-6 6l6 6" />
    </Svg>
  );
}

export function IconChevronRight({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="m9 6l6 6l-6 6" />
    </Svg>
  );
}

export function IconChevronDown({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="m6 9l6 6l6-6" />
    </Svg>
  );
}

export function IconHome({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M17 21H7a4 4 0 0 1-4-4v-6.292a4 4 0 0 1 1.927-3.421l5-3.03a4 4 0 0 1 4.146 0l5 3.03A4 4 0 0 1 21 10.707V17a4 4 0 0 1-4 4m-8-4h6" />
    </Svg>
  );
}

export function IconAlbum({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2S2 6.477 2 12s4.477 10 10 10" />
      <path d="M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6" />
    </Svg>
  );
}

export function IconGenres({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M14 20.4v-5.8a.6.6 0 0 1 .6-.6h5.8a.6.6 0 0 1 .6.6v5.8a.6.6 0 0 1-.6.6h-5.8a.6.6 0 0 1-.6-.6Zm-11 0v-5.8a.6.6 0 0 1 .6-.6h5.8a.6.6 0 0 1 .6.6v5.8a.6.6 0 0 1-.6.6H3.6a.6.6 0 0 1-.6-.6Zm11-11V3.6a.6.6 0 0 1 .6-.6h5.8a.6.6 0 0 1 .6.6v5.8a.6.6 0 0 1-.6.6h-5.8a.6.6 0 0 1-.6-.6Zm-11 0V3.6a.6.6 0 0 1 .6-.6h5.8a.6.6 0 0 1 .6.6v5.8a.6.6 0 0 1-.6.6H3.6a.6.6 0 0 1-.6-.6Z" />
    </Svg>
  );
}

export function IconRadio({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M17.5 8S19 9.5 19 12s-1.5 4-1.5 4m3-11S23 7.5 23 12s-2.5 7-2.5 7M6.5 8S5 9.5 5 12s1.5 4 1.5 4m-3-11S1 7.5 1 12s2.5 7 2.5 7" />
      <path d="M12 13a1 1 0 1 0 0-2a1 1 0 0 0 0 2" fill="currentColor" />
    </Svg>
  );
}

export function IconDownload({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M6 20h12M12 4v12m0 0l3.5-3.5M12 16l-3.5-3.5" />
    </Svg>
  );
}

export function IconSettings({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6" />
      <path d="m19.622 10.395l-1.097-2.65L20 6l-2-2l-1.735 1.483l-2.707-1.113L12.935 2h-1.954l-.632 2.401l-2.645 1.115L6 4L4 6l1.453 1.789l-1.08 2.657L2 11v2l2.401.656L5.516 16.3L4 18l2 2l1.791-1.46l2.606 1.072L11 22h2l.604-2.387l2.651-1.098C16.697 18.832 18 20 18 20l2-2l-1.484-1.75l1.098-2.652l2.386-.62V11z" />
    </Svg>
  );
}

