import { memo } from "react";
import logoUrl from "../../assets/brand/axion-logo.png";
import markUrl from "../../assets/brand/axion-mark.png";

/// AXION brand assets come from the approved main logo `AXION-logo(mian).svg`.
/// `axion-logo.png` is the trimmed full lockup and `axion-mark.png` is its orbital "A" symbol.

export const AXION_LOGO_URL = logoUrl;
export const AXION_MARK_URL = markUrl;

interface AxionMarkProps {
  /** Rendered height in pixels. The orbital "A" mark is wider than tall (512 × 295). */
  height?: number;
  className?: string;
}

export const AxionMark = memo(function AxionMark({ height = 28, className }: AxionMarkProps) {
  return <img className={className ? `brand-mark-img ${className}` : "brand-mark-img"} src={markUrl} height={height} alt="AXION" draggable={false} />;
});

export const AxionLogo = memo(function AxionLogo({ className, height = 64 }: { className?: string; height?: number }) {
  return <img className={className ? `brand-logo-img ${className}` : "brand-logo-img"} src={logoUrl} height={height} alt="AXION — Engineered for Intelligence" draggable={false} />;
});

export function AxionWordmark({ compact = false }: { compact?: boolean }) {
  if (compact) return <AxionMark height={24} className="brand-mark" />;
  return (
    <span className="brand-lockup">
      <AxionLogo height={58} />
      <small className="brand-tagline">ENGINEERED FOR INTELLIGENCE</small>
    </span>
  );
}
