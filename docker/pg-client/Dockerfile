# 本番 DB（Neon）のバックアップ・権限付与に使う PostgreSQL クライアント（docs/operations.md 参照）
# postgres:17 には CA 証明書が入っていないため、サーバー証明書の検証（sslmode=verify-full）用に追加する
FROM postgres:17

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# OS の CA 証明書で検証する（接続 URL に sslrootcert を書かなくてよい）。
# この設定では sslmode=require など検証しない設定での接続は失敗する
ENV PGSSLROOTCERT=system
