# Reproducible isolated ATLAS application container (Bun 1.4.4)
FROM oven/bun:1.4.4

WORKDIR /app
ENV NODE_ENV=production \
    PORT=10000 \
    ATLAS_ENV=staging \
    ATLAS_RUN_MIGRATIONS=false

RUN chown bun:bun /app
USER bun
COPY --chown=bun:bun package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY --chown=bun:bun . .

EXPOSE 10000
CMD ["bun", "run", "start"]
