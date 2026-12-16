# Reproducible isolated ATLAS application container (Bun 1.4.4)
FROM oven/bun:1.4.4

WORKDIR /app
ENV NODE_ENV=production \
    PORT=10000 \
    ATLAS_RUN_MIGRATIONS=false

RUN chown bun:bun /app
USER bun
COPY --chown=bun:bun package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY --chown=bun:bun . .

EXPOSE 10000
CMD ["sh", "-c", "if [ \"${ATLAS_ENV:-}\" = \"staging\" ] && [ \"${ATLAS_RESTORE_DRILL_ENABLED:-false}\" = \"true\" ]; then echo \"[ATLAS] staging restore drill starting\"; bun run restore:staging; restore_exit=$?; if [ \"$restore_exit\" -eq 0 ]; then echo \"[ATLAS] staging restore drill completed\"; else echo \"[ATLAS] staging restore drill failed with exit code $restore_exit\"; fi; fi; exec bun run start"]
