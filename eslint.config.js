import globals from 'globals';

const safetyRules = {
    'no-constant-binary-expression': 'error',
    'no-dupe-args': 'error',
    'no-dupe-keys': 'error',
    'no-unreachable': 'error',
    'valid-typeof': 'error'
};

export default [
    {
        ignores: [
            'node_modules/**',
            'public/js/app.js',
            'public/js/app.js.map',
            'public/js/rtsp-relay.js'
        ]
    },
    {
        files: [
            'app.js',
            'config/**/*.js',
            'middlewares/**/*.js',
            'models/**/*.js',
            'routes/**/*.js',
            'utils/**/*.js'
        ],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: globals.node
        },
        rules: safetyRules
    },
    {
        files: ['public/js/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'script',
            globals: {
                ...globals.browser,
                ...globals.jquery
            }
        },
        rules: safetyRules
    },
    {
        files: ['public/js/core/**/*.js', 'public/js/charts/**/*.js', 'public/js/features/**/*.js'],
        languageOptions: {
            sourceType: 'module'
        }
    },
    {
        files: ['test/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: globals.node
        },
        rules: safetyRules
    }
];
