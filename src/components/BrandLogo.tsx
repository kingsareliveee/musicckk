import React from "react";
import { cn } from "../utils/cn";

interface BrandLogoProps {
  size?: number;
  spin?: boolean;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 28,
  spin = false,
  className,
}) => {
  return (
    <span
      className={cn(
        "relative inline-flex items-center justify-center rounded-full overflow-hidden flex-shrink-0 bg-black select-none",
        spin && "vinyl-spin",
        className
      )}
      style={{
        width: size,
        height: size,
        boxShadow: "0 0 0 1px rgba(255,255,255,0.16), 0 4px 14px rgba(0,0,0,0.45)",
      }}
    >
      <img
        src="/favicon.png"
        alt="MUSICK"
        width={size}
        height={size}
        className="w-full h-full object-cover"
        decoding="async"
      />
    </span>
  );
};
