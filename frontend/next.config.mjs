/** @type {import('next').NextConfig} */
const backendTarget = process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:3001";

const nextConfig = {
  reactStrictMode: true,
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [
      {
        source: "/socket.io/",
        destination: `${backendTarget}/socket.io/`,
      },
      {
        source: "/socket.io/:path*",
        destination: `${backendTarget}/socket.io/:path*`,
      },
    ];
  },
};

export default nextConfig;
