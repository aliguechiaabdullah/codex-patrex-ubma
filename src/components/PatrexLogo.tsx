import React from "react";

interface PatrexLogoProps {
  variant?: "lockup" | "icon" | "mono-dark" | "mono-light";
  size?: number;
  className?: string;
}

export function PatrexLogo({
  variant = "lockup",
  size = 28,
  className = "",
}: PatrexLogoProps) {
  const stemColor = variant === "mono-light" ? "#FFFFFF" : "#0F172A";
  const wingColor =
    variant === "mono-light"
      ? "#FFFFFF"
      : variant === "mono-dark"
        ? "#0F172A"
        : "#2563EB";
  const textColor = variant === "mono-light" ? "#FFFFFF" : "#0F172A";

  return (
    <span
      dir="ltr"
      className={`inline-flex items-center gap-2 select-none shrink-0 ${className}`}
      style={{ direction: "ltr" }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="4" y="4" width="6" height="24" fill={stemColor} />
        <path d="M10 4H27V20H21.5V15H22V9H10V4Z" fill={wingColor} />
        <rect x="10" y="15" width="4.5" height="5" fill={wingColor} />
      </svg>
      {variant !== "icon" && (
        <span
          className="font-bold tracking-tight leading-none"
          style={{
            color: textColor,
            fontSize: Math.round(size * 0.72),
          }}
        >
          Patrex
        </span>
      )}
    </span>
  );
}
