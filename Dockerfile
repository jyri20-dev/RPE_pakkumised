FROM node:20-alpine
WORKDIR /app
COPY package.json server.js seed.js ./
COPY lib ./lib
COPY public ./public
COPY templates ./templates
ENV PORT=8573 DATA_DIR=/data
VOLUME /data
EXPOSE 8573
USER node
CMD ["node", "server.js"]
