FROM node:24-alpine
WORKDIR /usr/src/app

# Copie stricte des définitions de paquets
COPY package*.json ./

# npm ci --omit=dev exclut les outils de test de l'image d'exécution
RUN npm ci --omit=dev

# Copie du reste du code source
COPY . .

EXPOSE 3000
CMD ["node", "server.js"]