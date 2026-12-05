import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  serverExternalPackages: ["pdfkit", "bcryptjs", "pg", "smtp-server", "mailparser", "nodemailer"],
  images: {
    unoptimized: true,
  },
  async headers() {
    const devHeaders = [
      { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
      { key: "Cache-Control", value: "no-store, no-cache, must-revalidate, private" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
    ];
    return [
      { source: "/dev-console", headers: devHeaders },
      { source: "/dev-console/:path*", headers: devHeaders },
      { source: "/api/dev-console/:path*", headers: devHeaders },
    ];
  },
};

export default nextConfig;
