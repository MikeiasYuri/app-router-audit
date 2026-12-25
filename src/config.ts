import fs from "node:fs";
import path from "node:path";
import type { AuditConfig, Severity } from "./types.js";

export const DEFAULT_IGNORE_DIRS = [
  "node_modules",
  ".next",
  ".git",
  "dist",
  "dist-test",
  "build",
  "out",
  "coverage",
  ".turbo",
  ".vercel",
  ".cache",
  "storybook-static",
];

export const DEFAULT_SERVER_ONLY_PACKAGES = [
  "server-only",
  "next/headers",
  "next/cache",
  "fs",
  "fs/promises",
  "node:fs",
  "node:fs/promises",
  "child_process",
  "node:child_process",
  "worker_threads",
  "node:worker_threads",
  "cluster",
  "node:cluster",
  "net",
  "node:net",
  "tls",
  "node:tls",
  "dns",
  "node:dns",
  "dgram",
  "node:dgram",
  "http2",
  "node:http2",
  "readline",
  "node:readline",
  "inspector",
  "node:inspector",
  "sqlite",
  "node:sqlite",
  "node:os",
  "node:http",
  "node:https",
  "node:zlib",
  "node:async_hooks",
  "node:v8",
  "node:vm",
  "node:module",
  "node:perf_hooks",
  "node:diagnostics_channel",
  "pg",
  "mysql2",
  "better-sqlite3",
  "mongodb",
  "ioredis",
  "bcrypt",
  "bcryptjs",
  "argon2",
];

export const DEFAULT_CLIENT_PACKAGES = [
  "framer-motion",
  "motion",
  "recharts",
  "chart.js",
  "react-chartjs-2",
  "echarts",
  "@tanstack/react-query",
  "react-hook-form",
  "sonner",
  "vaul",
  "cmdk",
  "swiper",
  "embla-carousel-react",
  "next-themes",
  "zustand",
  "jotai",
  "react-redux",
  "@radix-ui/",
  "@headlessui/react",
  "@dnd-kit/",
  "leaflet",
  "react-leaflet",
  "mapbox-gl",
  "three",
  "@react-three/",
  "lottie-react",
];

export const DEFAULT_CONFIG: AuditConfig = {
  ignore: [...DEFAULT_IGNORE_DIRS],
  rules: {},
  serverOnlyPackages: [...DEFAULT_SERVER_ONLY_PACKAGES],
  clientPackages: [...DEFAULT_CLIENT_PACKAGES],
  envExampleFiles: [".env.example", ".env.sample", ".env.template"],
  ignoreEnvNames: ["NODE_ENV", "NEXT_RUNTIME", "NEXT_PHASE"],
};

const CONFIG_FILENAMES = [
  "app-router-audit.config.json",
  ".app-router-auditrc.json",
  ".app-router-auditrc",
];

function isValidSeverityOrOff(value: unknown): value is Severity | "off" {
  return value === "error" || value === "warn" || value === "info" || value === "off";
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === "string");
}

export function loadConfig(rootDir: string, explicitConfigPath?: string): AuditConfig {
  const config: AuditConfig = {
    ignore: [...DEFAULT_CONFIG.ignore],
    rules: { ...DEFAULT_CONFIG.rules },
    serverOnlyPackages: [...DEFAULT_CONFIG.serverOnlyPackages],
    clientPackages: [...DEFAULT_CONFIG.clientPackages],
    envExampleFiles: [...DEFAULT_CONFIG.envExampleFiles],
    ignoreEnvNames: [...DEFAULT_CONFIG.ignoreEnvNames],
  };

  let targetPath: string | null = null;
  if (explicitConfigPath) {
    targetPath = path.resolve(rootDir, explicitConfigPath);
    if (!fs.existsSync(targetPath)) {
      throw new Error(`Config file not found: ${targetPath}`);
    }
  } else {
    for (const candidate of CONFIG_FILENAMES) {
      const fullPath = path.join(rootDir, candidate);
      if (fs.existsSync(fullPath)) {
        targetPath = fullPath;
        break;
      }
    }
  }

  if (!targetPath) {
    return config;
  }

  const rawText = fs.readFileSync(targetPath, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid JSON in config file ${targetPath}: ${message}`);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Config file must contain a JSON object: ${targetPath}`);
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.rules !== undefined && (typeof obj.rules !== "object" || obj.rules === null || Array.isArray(obj.rules))) {
    throw new Error(`Invalid app-router-audit config: "rules" must be an object: ${targetPath}`);
  }
  for (const key of ["ignore", "serverOnlyPackages", "clientPackages", "ignoreEnvNames"] as const) {
    const value = obj[key];
    if (value !== undefined && (!Array.isArray(value) || value.some((item) => typeof item !== "string"))) {
      throw new Error(`Invalid app-router-audit config: "${key}" must be an array of strings: ${targetPath}`);
    }
  }

  const extraIgnore = asStringArray(obj.ignore);
  if (extraIgnore) {
    config.ignore = Array.from(new Set([...config.ignore, ...extraIgnore]));
  }

  if (obj.rules && typeof obj.rules === "object" && !Array.isArray(obj.rules)) {
    for (const [ruleId, value] of Object.entries(obj.rules as Record<string, unknown>)) {
      if (isValidSeverityOrOff(value)) {
        config.rules[ruleId] = value;
      }
    }
  }

  const extraServerPackages = asStringArray(obj.serverOnlyPackages);
  if (extraServerPackages) {
    config.serverOnlyPackages = Array.from(
      new Set([...config.serverOnlyPackages, ...extraServerPackages]),
    );
  }

  const extraClientPackages = asStringArray(obj.clientPackages);
  if (extraClientPackages) {
    config.clientPackages = Array.from(
      new Set([...config.clientPackages, ...extraClientPackages]),
    );
  }

  const envExampleFiles = asStringArray(obj.envExampleFiles);
  if (envExampleFiles && envExampleFiles.length > 0) {
    config.envExampleFiles = envExampleFiles;
  }

  const ignoreEnvNames = asStringArray(obj.ignoreEnvNames);
  if (ignoreEnvNames) {
    config.ignoreEnvNames = Array.from(new Set([...config.ignoreEnvNames, ...ignoreEnvNames]));
  }

  return config;
}
