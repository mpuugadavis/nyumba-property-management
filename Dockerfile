FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=4173 NYUMBA_DATA_DIR=/var/lib/nyumba BACKUP_DIR=/var/backups/nyumba
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /var/lib/nyumba /var/backups/nyumba && chown -R node:node /app /var/lib/nyumba /var/backups/nyumba
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node backend ./backend
COPY --chown=node:node scripts ./scripts
USER node
EXPOSE 4173
VOLUME ["/var/lib/nyumba", "/var/backups/nyumba"]
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4173/api/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "backend/server.mjs"]
