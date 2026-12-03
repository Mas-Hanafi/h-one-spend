import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  preview: {
    realtime: true,
  },
  auth: false,
  aiGateway: true,
  functions: {
    spendapi: {
      name: "HOne Spend API",
      source: "./neon/api.ts",
      env: {
        REALTIME_SIGNING_SECRET: { value: process.env.NEON_REALTIME_SECRET, required: false },
        REALTIME_PUBLIC_URL: { value: process.env.NEON_REALTIME_URL, required: false },
      },
    },
  },
  buckets: {
    uploads: { access: "private" },
  },
  branch: (branch) => {
    if (branch.isDefault) {
      return {};
    }
    if (!branch.exists) {
      return { ttl: "7d" };
    }
    return {};
  },
});
