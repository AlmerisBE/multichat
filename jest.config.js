module.exports = {
    testEnvironment: 'node',
    
    // ⚡ Redirection stricte de @redis/client vers notre mock global dans __mocks__
    moduleNameMapper: {
        '^@redis/client$': '<rootDir>/__mocks__/@redis/client.js'
    },

    // 📊 Reprise de tes règles de couverture de code Focal
    collectCoverageFrom: [
        'core/**/*.js',
        'modules/**/*.js',
        'plugins/**/*.js'
    ],
    coveragePathIgnorePatterns: [
        '/node_modules/',
        '/public/'
    ]
};