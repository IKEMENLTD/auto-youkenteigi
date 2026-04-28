# syntax=docker/dockerfile:1.7
# Base image を digest pin (Renovate dockerfile manager で更新)
# node:20-bookworm-slim
FROM node:20-bookworm-slim@sha256:cb842dc70be6a3e3a92d31bf81cefe55ee5872b32bfeb9d39fb88dd23c12c80f

# 必要最小限のシステムパッケージ
# - tini: 子プロセス (claude → MCP) のシグナル伝播 + ゾンビ刈り取り
# - procps: tree-kill が ps を使う
# - curl: HEALTHCHECK 用
# - ca-certificates: HTTPS 通信
# (git は実行時不要なので削除。コンテナ内 RCE 後の C2 経路を減らす)
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl tini procps \
    && rm -rf /var/lib/apt/lists/*

# Claude Code CLI と Drive MCP を事前インストール (npx -y のコールドスタート回避)
# バージョンは ARG で固定し、Renovate で週次更新する想定。
# --ignore-scripts: postinstall script 経由のサプライチェーン攻撃を遮断
# npm audit signatures: npm provenance / Sigstore 署名を検証 (Anthropic 公式以外を弾く)
ARG CLAUDE_CLI_VERSION=2.1.112
ARG GDRIVE_MCP_VERSION=0.2.0
RUN npm install -g --ignore-scripts \
      "@anthropic-ai/claude-code@${CLAUDE_CLI_VERSION}" \
      "@isaacphi/mcp-gdrive@${GDRIVE_MCP_VERSION}" \
 && npm audit signatures --omit=dev --prefix "$(npm root -g)/.." || \
      (echo "[FATAL] npm package signature verification failed" && exit 1) \
 && npm cache clean --force \
 && claude --version

WORKDIR /app

# 依存だけ先 (Docker layer cache)
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && npm cache clean --force

COPY mcp-transcript-db/package.json mcp-transcript-db/package-lock.json* ./mcp-transcript-db/
RUN cd mcp-transcript-db && npm ci --omit=dev && npm cache clean --force

# アプリ本体
COPY . .

# 非 root 化
RUN groupadd -r app && useradd -r -g app -d /app -s /sbin/nologin app \
    && mkdir -p /var/data/gdrive \
    && chown -R app:app /app /var/data
USER app

ENV NODE_ENV=production \
    PORT=3000 \
    PLUGIN_DIR=/app

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://localhost:3000/healthz || exit 1

# tini で claude プロセスツリーへ SIGTERM を確実に伝播
ENTRYPOINT ["/usr/bin/tini", "-g", "--"]
CMD ["node", "server.js"]
