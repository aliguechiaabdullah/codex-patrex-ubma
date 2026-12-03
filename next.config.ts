import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdfkit", "bcryptjs", "pg", "smtp-server", "mailparser", "nodemailer"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
