/** @type {import('next').NextConfig} */
const nextConfig = {
  // The database client includes a native piece for local SQLite files, so it must not be bundled.
  experimental: {
    serverComponentsExternalPackages: ["@libsql/client", "libsql"],
  },
};

export default nextConfig;
