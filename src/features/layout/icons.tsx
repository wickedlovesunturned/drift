/** Title bar icons: history navigation plus Windows-style window controls. */

import type { ReactNode } from "react";

type IconProps = { size?: number; className?: string };

function Svg({ size = 16, className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {children}
    </svg>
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

function WinSvg({ children }: { children: ReactNode }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

export function IconWinMinimize() {
  return (
    <WinSvg>
      <path d="M2.5 6h7" />
    </WinSvg>
  );
}

export function IconWinMaximize() {
  return (
    <WinSvg>
      <rect x="2" y="2" width="8" height="8" rx="2.2" />
    </WinSvg>
  );
}

export function IconWinRestore() {
  return (
    <WinSvg>
      <rect x="1.75" y="4" width="6.25" height="6.25" rx="1.8" />
      <path d="M4.25 1.75h3.9a2.1 2.1 0 0 1 2.1 2.1v3.9" />
    </WinSvg>
  );
}

export function IconWinClose() {
  return (
    <WinSvg>
      <path d="M2.75 2.75l6.5 6.5M9.25 2.75l-6.5 6.5" />
    </WinSvg>
  );
}
