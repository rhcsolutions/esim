// pm2 process definition for esim.heimman.com. `pm2 start ecosystem.config.js` from this directory.
module.exports = {
  apps: [{
    name: "esim.heimman.com",
    script: "app.js",
    cwd: "/home/esim-heimman/htdocs/esim.heimman.com",
    instances: 1,
    exec_mode: 'fork',
    max_memory_restart: '512M',
    env: { NODE_ENV: 'production', PORT: 3002 },
    out_file: "/home/esim-heimman/logs/nodejs/out.log",
    error_file: "/home/esim-heimman/logs/nodejs/error.log",
  }],
};
