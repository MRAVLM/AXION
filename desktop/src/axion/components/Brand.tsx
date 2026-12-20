import { memo } from "react";
import logoUrl from "../../assets/brand/axion-logo.webp";
import markUrl from "../../assets/brand/axion-mark.webp";

/// AXION brand assets come from the approved main logo `AXION-logo(mian).svg`.
/// `axion-logo.webp` is the trimmed full lockup and `axion-mark.webp` is its orbital "A" symbol;
/// both are generated from the PNGs by `scripts/optimize-brand-assets.py`.
/// Use the full lockup once (sidebar). Use the animated orb for hero moments only.

export const AXION_LOGO_URL = logoUrl;
export const AXION_MARK_URL = markUrl;

interface AxionMarkProps {
  height?: number;
  className?: string;
}

export const AxionMark = memo(function AxionMark({ height = 28, className }: AxionMarkProps) {
  return <img className={className ? `brand-mark-img ${className}` : "brand-mark-img"} src={markUrl} height={height} alt="" aria-hidden draggable={false} />;
});

export const AxionLogo = memo(function AxionLogo({ className, height = 64 }: { className?: string; height?: number }) {
  return <img className={className ? `brand-logo-img ${className}` : "brand-logo-img"} src={logoUrl} height={height} alt="AXION — Engineered for Intelligence" draggable={false} />;
});

/// Animated orbital mark: the real logo PNG floats inside two slow orbit rings with a soft
/// accent glow. Decorative only (`aria-hidden`); all motion is disabled by reduce-motion.
export const AxionOrb = memo(function AxionOrb({ size = 96, className }: { size?: number; className?: string }) {
  return (
    <span className={className ? `axion-orb ${className}` : "axion-orb"} style={{ width: size, height: size }} aria-hidden>
      <span className="orb-glow" />
      <span className="orb-ring r1" />
      <span className="orb-ring r2" />
      <img className="orb-mark" src={markUrl} alt="" draggable={false} />
      <span className="orb-spark s1" />
      <span className="orb-spark s2" />
    </span>
  );
});
