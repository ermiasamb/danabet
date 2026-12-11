const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

module.exports = {
  apps: [
    {
      name: "danabet-api",
      cwd: path.join(ROOT, "backend"),
      script: "dist/src/main.js",
      instances: process.env.API_WORKERS ? Number(process.env.API_WORKERS) : 2,
      exec_mode: "cluster",
      max_memory_restart: "512M",
      kill_timeout: 10000,
      listen_timeout: 10000,
      merge_logs: true,
      env: {
        NODE_ENV: "production",
        APP_ENV: "production",
        APP_ROLE: "api",
        PORT: process.env.API_PORT || 3001,
      },
    },
    {
      name: "danabet-worker",
      cwd: path.join(ROOT, "backend"),
      script: "dist/src/main.js",
      instances: 1,
      exec_mode: "fork",
      max_memory_restart: "512M",
      kill_timeout: 10000,
      merge_logs: true,
      env: {
        NODE_ENV: "production",
        APP_ENV: "production",
        APP_ROLE: "worker",
        PORT: process.env.WORKER_PORT || 3011,
      },
    },
    {
      name: "danabet-web",
      cwd: path.join(ROOT, "frontend"),
      script: "node_modules/.bin/next",
      args: "start -H 127.0.0.1 -p 3000",
      instances: 1,
      exec_mode: "fork",
      max_memory_restart: "512M",
      kill_timeout: 10000,
      env: {
        NODE_ENV: "production",
        BACKEND_INTERNAL_URL: "http://127.0.0.1:3001",
      },
    },
    {
      name: "danabet-admin",
      cwd: path.join(ROOT, "admin_portal"),
      script: "node_modules/.bin/next",
      args: "start -H 127.0.0.1 -p 3002",
      instances: 1,
      exec_mode: "fork",
      max_memory_restart: "384M",
      kill_timeout: 10000,
      env: {
        NODE_ENV: "production",
        BACKEND_INTERNAL_URL: "http://127.0.0.1:3001",
      },
    },
  ],
};
