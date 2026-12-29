FROM node:24-alpine
WORKDIR /usr/src/app

# Copie stricte des définitions de paquets
COPY package*.json ./

# npm ci --omit=dev exclut les outils de test de l'image d'exécution
RUN npm ci --omit=dev

# Copie du reste du code source
COPY . .

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]