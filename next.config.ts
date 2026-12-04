import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  serverExternalPackages: ["pdfkit", "bcryptjs", "pg", "smtp-server", "mailparser", "nodemailer"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
