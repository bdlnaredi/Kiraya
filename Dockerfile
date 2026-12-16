FROM node:22-alpine
RUN apk add --no-cache tzdata python3 make g++
ENV NODE_ENV=production TZ=Asia/Kolkata DATA_DIR=/data PORT=8098
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && apk del python3 make g++
COPY src ./src
COPY public ./public
COPY fonts ./fonts
VOLUME /data
EXPOSE 8098
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://localhost:8098/healthz || exit 1
CMD ["node", "src/server.js"]
