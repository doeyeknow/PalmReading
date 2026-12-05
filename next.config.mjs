/** @type {import('next').NextConfig} */
const pagesBuild = process.env.NEXT_PAGES === "1";

const nextConfig = {
  reactStrictMode: true,
  ...(pagesBuild
    ? {
        output: "export",
        trailingSlash: true,
        images: { unoptimized: true },
      }
    : {}),
};

export default nextConfig;
