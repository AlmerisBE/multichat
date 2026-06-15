const fs = require('fs');
const path = require('path');

// Configuration du bundle
const OUTPUT_FILE = path.join(__dirname, '../app_snapshot.txt');
const ROOT_DIR = path.join(__dirname, '../');

// Liste des dossiers et fichiers à ignorer absolument pour éviter de polluer le fichier
const EXCLUDE_DIRS = ['node_modules', '.git', 'data', 'scripts', '__tests__', 'coverage'];
const EXCLUDE_FILES = ['app_snapshot.txt', 'package-lock.json', '.env'];
const ALLOWED_EXTENSIONS = ['.js', '.json', '.html', '.css'];

let totalFilesBundled = 0;

function ensureDirectoryExistence(filePath) {
    const dirname = path.dirname(filePath);
    if (fs.existsSync(dirname)) return true;
    ensureDirectoryExistence(dirname);
    fs.mkdirSync(dirname);
}

function scanAndConcatenate(currentDir, stream) {
    const items = fs.readdirSync(currentDir);

    for (const item of items) {
        const fullPath = path.join(currentDir, item);
        const relativePath = path.relative(ROOT_DIR, fullPath);
        const stat = fs.statSync(fullPath);

        if (stat.isDirectory()) {
            // Ignorer les dossiers exclus
            if (EXCLUDE_DIRS.includes(item)) continue;
            scanAndConcatenate(fullPath, stream);
        } else if (stat.isFile()) {
            // Ignorer les fichiers exclus ou les extensions non textuelles
            if (EXCLUDE_FILES.includes(item)) continue;
            const ext = path.extname(item);
            if (!ALLOWED_EXTENSIONS.includes(ext)) continue;

            console.log(`📂 Concaténation de : ${relativePath}`);

            // Écriture d'un séparateur visuel clair pour l'analyse du code
            stream.write(`\n========================================================================\n`);
            stream.write(`📄 FICHIER : ${relativePath}\n`);
            stream.write(`========================================================================\n\n`);

            // Lecture et injection du contenu
            const content = fs.readFileSync(fullPath, 'utf8');
            stream.write(content);
            stream.write(`\n`);

            totalFilesBundled++;
        }
    }
}

function generateBundle() {
    console.log(`🚀 Début de la génération de l'instantané du code...`);

    // Nettoyage de l'ancien snapshot s'il existe
    if (fs.existsSync(OUTPUT_FILE)) {
        fs.unlinkSync(OUTPUT_FILE);
    }

    ensureDirectoryExistence(OUTPUT_FILE);
    const writeStream = fs.createWriteStream(OUTPUT_FILE, { flags: 'a', encoding: 'utf8' });

    writeStream.on('open', () => {
        writeStream.write(`========================================================================\n`);
        writeStream.write(`💻 ALMERIS MULTICHAT - SNAPSHOT COMPLET DU CODE\n`);
        writeStream.write(`📅 Généré le : ${new Date().toLocaleString()}\n`);
        writeStream.write(`========================================================================\n\n`);

        scanAndConcatenate(ROOT_DIR, writeStream);
        writeStream.end();
    });

    writeStream.on('finish', () => {
        console.log(`\n✅ Instantané généré avec succès !`);
        console.log(`📦 ${totalFilesBundled} fichiers concaténés dans : ${OUTPUT_FILE}`);
        console.log(`💡 Astuce : Vous n'avez plus qu'à copier le contenu de ce fichier.`);
    });

    writeStream.on('error', (err) => {
        console.error(`❌ Erreur lors de l'écriture du snapshot :`, err.message);
    });
}

generateBundle();