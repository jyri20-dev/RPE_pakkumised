FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
WORKDIR /app
COPY --chmod=u=rwX,go=rX package.json server.js seed.js ./
COPY --chmod=u=rwX,go=rX lib ./lib
COPY --chmod=u=rwX,go=rX public ./public
COPY --chmod=u=rwX,go=rX templates ./templates
ENV PORT=8573 DATA_DIR=/data
VOLUME /data
EXPOSE 8573
USER node
CMD ["node", "server.js"]
