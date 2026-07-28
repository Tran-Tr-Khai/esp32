module.exports = {
    apps: [
        {
            name: 'esp32',
            script: './app.js',
            cwd: __dirname,
            instances: 1,
            exec_mode: 'fork',
            watch: false,
            autorestart: true,
            max_memory_restart: '2G',
            restart_delay: 5000,
            exp_backoff_restart_delay: 100,
            kill_timeout: 15000,
            listen_timeout: 20000,
            merge_logs: true,
            time: true,
            env: {
                NODE_ENV: 'production'
            }
        }
    ]
};
