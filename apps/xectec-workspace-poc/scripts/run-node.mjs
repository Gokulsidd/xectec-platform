import { spawn } from "node:child_process";

const [mode = "dev", nodeCode = "th-app-01", port = "3011"] = process.argv.slice(2);
const label =
  nodeCode === "th-app-02"
    ? "Thailand Node 2 (app2)"
    : nodeCode === "th-app-01"
      ? "Thailand Node 1 (app1)"
      : `App Node (${nodeCode})`;

const peerUrl =
  nodeCode === "th-app-01"
    ? "http://localhost:3012"
    : nodeCode === "th-app-02"
      ? "http://localhost:3011"
      : "";

const env = {
  ...process.env,
  XECTEC_NODE_CODE: process.env.XECTEC_NODE_CODE || nodeCode,
  XECTEC_NODE_LABEL: process.env.XECTEC_NODE_LABEL || label,
  XECTEC_NODE_PORT: process.env.XECTEC_NODE_PORT || port,
  NEXT_PUBLIC_NODE_CODE: process.env.NEXT_PUBLIC_NODE_CODE || nodeCode,
  NEXT_PUBLIC_NODE_LABEL: process.env.NEXT_PUBLIC_NODE_LABEL || label,
  NEXT_PUBLIC_PEER_NODE_URL: process.env.NEXT_PUBLIC_PEER_NODE_URL || peerUrl,
};

const isWin = process.platform === "win32";
const child = spawn(
  isWin ? "npx.cmd" : "npx",
  ["next", mode, "-p", port],
  {
    stdio: "inherit",
    env,
    shell: isWin,
  }
);

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
