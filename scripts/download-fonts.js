const fs = require('fs');
const https = require('https');
const path = require('path');

// Création du dossier cible s'il n'existe pas
const fontsDir = path.join(__dirname, '../public/fonts');
if (!fs.existsSync(fontsDir)) {
    fs.mkdirSync(fontsDir, { recursive: true });
}

// Liste des polices à récupérer (Format ultra-compressé WOFF2 via Fontsource)
const fonts = {
    'ubuntu-regular.woff2': 'https://cdn.jsdelivr.net/npm/@fontsource/ubuntu@5.0.8/files/ubuntu-latin-400-normal.woff2',
    'ubuntu-italic.woff2': 'https://cdn.jsdelivr.net/npm/@fontsource/ubuntu@5.0.8/files/ubuntu-latin-400-italic.woff2',
    'ubuntu-bold.woff2': 'https://cdn.jsdelivr.net/npm/@fontsource/ubuntu@5.0.8/files/ubuntu-latin-700-normal.woff2',
    'exo-600.woff2': 'https://cdn.jsdelivr.net/npm/@fontsource/exo@5.0.8/files/exo-latin-600-normal.woff2',
    'exo-800.woff2': 'https://cdn.jsdelivr.net/npm/@fontsource/exo@5.0.8/files/exo-latin-800-normal.woff2'
};

console.log("📥 Téléchargement des polices locales en cours...");

Object.entries(fonts).forEach(([filename, url]) => {
    const filePath = path.join(fontsDir, filename);
    https.get(url, (res) => {
        if (res.statusCode !== 200) {
            console.error(`❌ Échec pour ${filename} (Code: ${res.statusCode})`);
            return;
        }
        const stream = fs.createWriteStream(filePath);
        res.pipe(stream);
        stream.on('finish', () => console.log(`✅ ${filename} sauvegardé avec succès.`));
    }).on('error', (err) => console.error(`❌ Erreur réseau pour ${filename}:`, err.message));
});