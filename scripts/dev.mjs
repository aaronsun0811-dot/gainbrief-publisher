import { spawn } from "node:child_process";

const children = [
  spawn("node", ["server/index.mjs"], { stdio: "inherit" }),
  spawn("pnpm", ["vite", "--host", "127.0.0.1"], { stdio: "inherit" }),
];

function shutdown(signal) {
  for (const child of children) {
    if (!child.killed) child.kill(signal);
  }
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    shutdown(signal);
    process.exit(0);
  });
}

for (const child of children) {
  child.on("exit", (code) => {
    if (code && code !== 0) {
      shutdown("SIGTERM");
      process.exit(code);
    }
  });
}
