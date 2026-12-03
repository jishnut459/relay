FROM node:22.20.0-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .

FROM dependencies AS legacy-builder
RUN npm run build

# Size comparison only. Never published or deployed.
FROM node:22.20.0-alpine AS legacy
WORKDIR /app
COPY --from=legacy-builder /app/package.json ./
COPY --from=legacy-builder /app/node_modules ./node_modules
COPY --from=legacy-builder /app/.next ./.next
COPY --from=legacy-builder /app/public ./public

FROM dependencies AS builder
RUN NEXT_STANDALONE=1 npm run build

FROM node:22.20.0-alpine
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
EXPOSE 3000
USER node
CMD ["node", "server.js"]
