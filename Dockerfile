FROM node:20-alpine
WORKDIR /app
COPY package.json server.js seed.js ./
COPY lib ./lib
COPY public ./public
ENV PORT=8095 DATA_DIR=/data
VOLUME /data
EXPOSE 8095
USER node
CMD ["node", "server.js"]
