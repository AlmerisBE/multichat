FROM node:24-alpine
WORKDIR /usr/src/app

# Copie stricte des définitions de paquets
COPY package*.json ./

# npm ci garantit une installation exacte selon le package-lock.json, sans effets de bord
RUN npm ci

# Copie du reste du code source
COPY . .

EXPOSE 3000
CMD ["node", "server.js"]