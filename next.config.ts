import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // Le navigateur de dev peut ouvrir l'app en 127.0.0.1 (imposé par Spotify pour l'OAuth).
  allowedDevOrigins: ["127.0.0.1"],
};
export default config;
