FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
# yt-dlp for Capture's "Get the sound from this link" (src/linkFetch.ts). The official standalone build,
# fetched fresh on every deploy because sites change and yt-dlp keeps up.
ADD https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux /usr/local/bin/yt-dlp
RUN chmod 755 /usr/local/bin/yt-dlp && /usr/local/bin/yt-dlp --version
COPY tsconfig.json ./
COPY src ./src
COPY public ./public
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["npx", "tsx", "src/server.ts"]
