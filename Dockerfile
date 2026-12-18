FROM oven/bun:1.4.4

WORKDIR /app
ENV NODE_ENV=production \
    PORT=10000 \
    ATLAS_RUN_MIGRATIONS=false

RUN chown bun:bun /app
USER bun

COPY --chown=bun:bun package.json bun.lock ./
RUN bun install --frozen-lockfile --production

# Copy only runtime code and the authenticated integration registry.
# Imported upstream project source remains in GitHub quarantine, not in the app image.
COPY --chown=bun:bun src ./src
COPY --chown=bun:bun workers ./workers
COPY --chown=bun:bun integrations ./integrations

EXPOSE 10000
CMD ["bun", "run", "start"]
