export default {
    printWidth: 100,
    singleQuote: true,
    tabWidth: 4,
    trailingComma: 'none',
    endOfLine: 'auto',
    plugins: ['@poliklot/prettier-plugin-handlebars'],
    overrides: [
        {
            files: ['*.hbs', '*.handlebars'],
            options: {
                parser: 'handlebars',
                printWidth: 120,
                tabWidth: 2,
                useTabs: false,
                htmlWhitespaceSensitivity: 'ignore'
            }
        }
    ]
};
