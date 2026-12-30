#!/usr/bin/env node
/**
 * Monorepo IIS Default Web Site (iisnode) Standalone Packager
 *
 * Builds @xectec/portal and/or @xectec/admin with NEXT_OUTPUT_STANDALONE=1 and
 * NEXT_PUBLIC_BASE_PATH_URL set for IIS sub-applications (e.g. /XecTecPortal,
 * /XecTecAdmin), patches Next.js standalone server.js for iisnode Windows named
 * pipes, injects a zero-dependency root server.js shim that loads .env at startup,
 * writes an enterprise-hardened web.config, and produces ready-to-extract ZIPs.
 *
 * Standard root/Docker builds (`npm run build:portal`, `npm run build:admin`,
 * `docker-compose.prod.yml`) remain completely unaffected when
 * NEXT_PUBLIC_BASE_PATH_URL is unset.
 *
 * Usage:
 *   node scripts/prepare-iis-subapp.mjs --app portal [--base-path /XecTecPortal]
 *   node scripts/prepare-iis-subapp.mjs --app admin  [--base-path /XecTecAdmin]
 *   node scripts/prepare-iis-subapp.mjs --app all
 *
 * Optional flags:
 *   --out-dir <path>      Output directory for ZIP archives (default: dist/iis-subapp)
 *   --api-url <url>       Default CONTROL_PLANE_INTERNAL_URL written to .env (default: http://127.0.0.1:8000)
 *   --skip-build          Package an existing .next/standalone output without re-running next build
 */

import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const APP_CONFIGS = {
  portal: {
    key: "portal",
    workspace: "@xectec/portal",
    appDirRel: path.join("apps", "xectec-portal"),
    defaultBasePath: "/XecTecPortal",
    extraDirs: ["config", "public"],
    maxUploadBytes: 15728640, // 15 MB
  },
  admin: {
    key: "admin",
    workspace: "@xectec/admin",
    appDirRel: path.join("apps", "xectec-admin"),
    defaultBasePath: "/XecTecAdmin",
    extraDirs: ["public"],
    maxUploadBytes: 15728640, // 15 MB (supports 10 MB invoice/receipt uploads + multipart overhead)
  },
};

function parseArgs(argv) {
  const args = {
    app: "all",
    basePath: "",
    outDir: path.join(REPO_ROOT, "dist", "iis-subapp"),
    apiUrl: "http://127.0.0.1:8000",
    skipBuild: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--app" && argv[i + 1]) {
      args.app = argv[++i].trim().toLowerCase();
    } else if (token === "--base-path" && argv[i + 1]) {
      args.basePath = argv[++i].trim();
    } else if (token === "--out-dir" && argv[i + 1]) {
      args.outDir = path.resolve(REPO_ROOT, argv[++i].trim());
    } else if (token === "--api-url" && argv[i + 1]) {
      args.apiUrl = argv[++i].trim();
    } else if (token === "--skip-build") {
      args.skipBuild = true;
    } else if (token === "--help" || token === "-h") {
      console.log(
        "Usage: node scripts/prepare-iis-subapp.mjs --app <portal|admin|all> [--base-path /XecTecPortal] [--out-dir dist/iis-subapp] [--api-url http://127.0.0.1:8000] [--skip-build]"
      );
      process.exit(0);
    }
  }
  return args;
}

function normalizeBasePath(raw, fallback) {
  const value = (raw || fallback || "").trim().replace(/\/+$/, "");
  if (!value || value === "/") {
    throw new Error(
      "IIS Default Web Site sub-application packaging requires a non-root base path (e.g. /XecTecPortal)."
    );
  }
  return value.startsWith("/") ? value : `/${value}`;
}

function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(
    date.getSeconds()
  )}`;
}

function buildRootShimSource(appDirRelPosix) {
  return `/**
 * IIS / iisnode root bootstrap shim for XecTec monorepo standalone build.
 *
 * 1. Loads runtime environment variables from .env in this IIS folder (without
 *    overwriting OS or iisnode-injected variables such as PORT).
 * 2. Launches the Next.js standalone server located at ./${appDirRelPosix}/server.js.
 *
 * Ops can edit .env in-place (e.g. CONTROL_PLANE_INTERNAL_URL) without rebuilding;
 * iisnode automatically restarts the worker when .env or web.config changes.
 */
'use strict';

const fs = require('fs');
const path = require('path');

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of raw.split(/\\r?\\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!key || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    // Never overwrite iisnode / OS injected variables (especially PORT named pipe)
    if (Object.prototype.hasOwnProperty.call(process.env, key) && process.env[key] !== '') {
      continue;
    }
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadDotEnv(path.join(__dirname, '.env'));

if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'production';
}

require(path.join(__dirname, '${appDirRelPosix}', 'server.js'));
`;
}

function buildHardenedWebConfig(maxUploadBytes) {
  return `<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <system.webServer>
    <!-- Enterprise hardening: hide remote IIS stack traces while passing through API JSON errors -->
    <httpErrors errorMode="DetailedLocalOnly" existingResponse="PassThrough" />

    <!-- Enterprise hardening: disable remote iisnode debugging & dev error pages; auto-reload on .env change -->
    <iisnode
      debuggingEnabled="false"
      devErrorsEnabled="false"
      loggingEnabled="true"
      logDirectory="iisnode"
      watchedFiles="web.config;.env"
    />

    <security>
      <requestFiltering removeServerHeader="true">
        <requestLimits maxAllowedContentLength="${maxUploadBytes}" />
        <hiddenSegments>
          <add segment=".env" />
          <add segment=".env.example" />
          <add segment="iisnode" />
        </hiddenSegments>
      </requestFiltering>
    </security>

    <httpProtocol>
      <customHeaders>
        <remove name="X-Powered-By" />
      </customHeaders>
    </httpProtocol>

    <handlers>
      <!-- Route all application requests to root server.js shim via iisnode -->
      <add name="iisnode" path="server.js" verb="*" modules="iisnode" />
    </handlers>

    <rewrite>
      <rules>
        <rule name="NextJsDynamicContent" stopProcessing="true">
          <match url="/*" />
          <action type="Rewrite" url="server.js" />
        </rule>
      </rules>
    </rewrite>
  </system.webServer>
</configuration>
`;
}

function buildRuntimeEnvTemplate(appName, basePath, apiUrl) {
  return `# =============================================================================
# ${appName} — IIS Default Web Site (${basePath}) Runtime Configuration
# Edit this file in-place inside your IIS application folder (no rebuild needed).
# iisnode watches .env and automatically restarts the Node worker on save.
# =============================================================================

# Internal URL of the XecTec Control Plane FastAPI service (NSSM service on localhost)
CONTROL_PLANE_INTERNAL_URL=${apiUrl}
CONTROL_PLANE_API_URL=${apiUrl}

# Built-in base path (informational — baked at build time via NEXT_PUBLIC_BASE_PATH_URL)
NEXT_PUBLIC_BASE_PATH_URL=${basePath}
`;
}

function runNextStandaloneBuild(cfg, basePath) {
  console.log(
    `\n[build] Building ${cfg.workspace} (standalone, NEXT_PUBLIC_BASE_PATH_URL=${basePath})...`
  );
  const env = {
    ...process.env,
    NODE_ENV: "production",
    NEXT_OUTPUT_STANDALONE: "1",
    NEXT_PUBLIC_BASE_PATH_URL: basePath,
  };

  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = spawnSync(
    npmCmd,
    ["run", "build", `--workspace=${cfg.workspace}`],
    {
      cwd: REPO_ROOT,
      env,
      stdio: "inherit",
      shell: process.platform === "win32",
    }
  );

  if (result.status !== 0) {
    throw new Error(`Next.js standalone build failed for ${cfg.workspace}.`);
  }
}

function patchStandaloneServerForIisnode(serverJsPath) {
  if (!fs.existsSync(serverJsPath)) {
    throw new Error(`Expected standalone server.js not found: ${serverJsPath}`);
  }
  const original = fs.readFileSync(serverJsPath, "utf8");
  const target = "parseInt(process.env.PORT, 10) || 3000";
  const replacement =
    "process.env.PORT && isNaN(process.env.PORT) ? process.env.PORT : (parseInt(process.env.PORT, 10) || 3000)";

  if (original.includes(replacement)) {
    console.log("  [ok] server.js already patched for iisnode named pipes.");
    return;
  }
  if (!original.includes(target)) {
    throw new Error(
      `Could not find expected PORT parsing pattern in ${serverJsPath}. Verify Next.js standalone server template.`
    );
  }
  const patched = original.replace(target, replacement);
  fs.writeFileSync(serverJsPath, patched, "utf8");
  console.log("  [ok] Patched server.js for iisnode Windows named-pipe PORT.");
}

function createZipArchive(sourceDir, zipPath) {
  const entries = fs
    .readdirSync(sourceDir)
    .filter((item) => !item.endsWith(".zip"));

  if (entries.length === 0) {
    throw new Error(`No files found in ${sourceDir} to archive.`);
  }

  try {
    const itemsArg = entries.map((e) => `"${e}"`).join(" ");
    execSync(`tar.exe -a -cf "${zipPath}" ${itemsArg}`, {
      cwd: sourceDir,
      stdio: "pipe",
    });
    return "tar.exe";
  } catch {
    const psItems = entries
      .map((e) => `'${path.join(sourceDir, e).replace(/'/g, "''")}'`)
      .join(",");
    execSync(
      `powershell -NoProfile -Command "Compress-Archive -Path ${psItems} -DestinationPath '${zipPath.replace(
        /'/g,
        "''"
      )}' -Force"`,
      { stdio: "inherit" }
    );
    return "Compress-Archive";
  }
}

function packageApp(cfg, options) {
  const envBasePath =
    options.app !== "all" ? process.env.NEXT_PUBLIC_BASE_PATH_URL : "";
  const basePath = normalizeBasePath(
    options.basePath || envBasePath,
    cfg.defaultBasePath
  );
  const appBaseName = basePath.replace(/^\/+/, "").replace(/\//g, "_");

  const appRoot = path.join(REPO_ROOT, cfg.appDirRel);
  const standaloneDir = path.join(appRoot, ".next", "standalone");
  const nestedAppDir = path.join(standaloneDir, cfg.appDirRel);

  if (!options.skipBuild) {
    runNextStandaloneBuild(cfg, basePath);
  }

  if (!fs.existsSync(standaloneDir) || !fs.existsSync(nestedAppDir)) {
    throw new Error(
      `Standalone output missing at ${nestedAppDir}. Run without --skip-build first.`
    );
  }

  console.log(
    `\n[package] Preparing IIS iisnode bundle for ${appBaseName} (${basePath})...`
  );

  // 1. Copy .next/static into standalone nested app directory
  const staticSrc = path.join(appRoot, ".next", "static");
  const staticDest = path.join(nestedAppDir, ".next", "static");
  if (fs.existsSync(staticSrc)) {
    fs.rmSync(staticDest, { recursive: true, force: true });
    fs.cpSync(staticSrc, staticDest, { recursive: true });
    console.log("  [ok] Copied .next/static into standalone app directory.");
  }

  // 2. Copy extra runtime folders (e.g. config/fallback-catalog.json, public/)
  for (const dirName of cfg.extraDirs) {
    const src = path.join(appRoot, dirName);
    const dest = path.join(nestedAppDir, dirName);
    if (fs.existsSync(src)) {
      fs.rmSync(dest, { recursive: true, force: true });
      fs.cpSync(src, dest, { recursive: true });
      console.log(`  [ok] Copied ${dirName}/ into standalone app directory.`);
    }
  }

  // 3. Patch nested Next.js server.js for iisnode named pipe PORT
  const nestedServerJs = path.join(nestedAppDir, "server.js");
  patchStandaloneServerForIisnode(nestedServerJs);

  // 4. Write zero-dependency root server.js shim that loads .env + launches nested server
  const appDirRelPosix = cfg.appDirRel.split(path.sep).join("/");
  fs.writeFileSync(
    path.join(standaloneDir, "server.js"),
    buildRootShimSource(appDirRelPosix),
    "utf8"
  );
  console.log("  [ok] Generated root server.js (.env loader + monorepo shim).");

  // 5. Write enterprise-hardened web.config
  fs.writeFileSync(
    path.join(standaloneDir, "web.config"),
    buildHardenedWebConfig(cfg.maxUploadBytes),
    "utf8"
  );
  console.log("  [ok] Generated hardened web.config (iisnode + URL Rewrite).");

  // 6. Write runtime .env and .env.example (editable in IIS folder without rebuild)
  const envContent = buildRuntimeEnvTemplate(
    appBaseName,
    basePath,
    options.apiUrl
  );
  fs.writeFileSync(path.join(standaloneDir, ".env.example"), envContent, "utf8");
  fs.writeFileSync(path.join(standaloneDir, ".env"), envContent, "utf8");
  console.log("  [ok] Generated runtime .env and .env.example.");

  // 7. Create timestamped + latest ZIP archive under outDir
  fs.mkdirSync(options.outDir, { recursive: true });
  for (const existing of fs.readdirSync(options.outDir)) {
    if (
      existing.startsWith(`${appBaseName}_`) &&
      existing.endsWith(".zip")
    ) {
      fs.unlinkSync(path.join(options.outDir, existing));
    }
  }

  const timestamp = formatTimestamp();
  const zipName = `${appBaseName}_${timestamp}.zip`;
  const zipPath = path.join(options.outDir, zipName);
  const latestPath = path.join(options.outDir, `${appBaseName}_latest.zip`);

  const tool = createZipArchive(standaloneDir, zipPath);
  fs.copyFileSync(zipPath, latestPath);

  const sizeMb = (fs.statSync(zipPath).size / (1024 * 1024)).toFixed(2);
  console.log(`  [ok] Created ${zipName} (${sizeMb} MB via ${tool})`);
  console.log(`  [ok] Output: ${zipPath}`);

  return { appBaseName, basePath, zipName, zipPath, latestPath, sizeMb };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const targets =
    options.app === "all"
      ? [APP_CONFIGS.portal, APP_CONFIGS.admin]
      : APP_CONFIGS[options.app]
        ? [APP_CONFIGS[options.app]]
        : null;

  if (!targets) {
    console.error(
      `Invalid --app value "${options.app}". Expected: portal, admin, or all.`
    );
    process.exit(1);
  }

  if (options.app === "all" && options.basePath) {
    console.error(
      "Do not pass --base-path when --app all is selected. Build portal and admin separately to customize base paths."
    );
    process.exit(1);
  }

  console.log("=== XecTec IIS Default Web Site (iisnode) Packager ===");
  const results = [];
  for (const cfg of targets) {
    results.push(packageApp(cfg, options));
  }

  console.log("\n=== Packaging Complete ===");
  for (const r of results) {
    console.log(
      `  - ${r.appBaseName} (${r.basePath}): ${r.zipPath} (${r.sizeMb} MB)`
    );
  }
  console.log(
    "\nExtract each ZIP directly into its IIS Default Web Site application folder (e.g. C:\\inetpub\\wwwroot\\XecTecPortal)."
  );
}

main();
