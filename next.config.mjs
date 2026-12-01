/** @type {import("next").NextConfig} */
const config = {
  // Prisma, mqtt und mDNS nur auf dem Server, nicht bündeln
  serverExternalPackages: ["@prisma/client", "mqtt", "multicast-dns"],
  poweredByHeader: false,
};

export default config;
