FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production \
    PORT=4340 \
    HOST=0.0.0.0 \
    MOCKHARBOR_SEED=1 \
    MOCKHARBOR_DATA=/data/mockharbor.json

COPY package.json ./
COPY src ./src
COPY public ./public

RUN mkdir -p /data && chown -R node:node /app /data

USER node

EXPOSE 4340
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4340/api/health || exit 1

CMD ["node", "src/server.js"]
