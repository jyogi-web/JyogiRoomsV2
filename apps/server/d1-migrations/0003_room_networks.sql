-- 部室の Wi-Fi の接続元ネットワーク（Web からの入室の判定に使う）
-- 毎分更新するため、Neon（PostgreSQL）を起動し続けないよう D1 に置く。
CREATE TABLE room_networks (
  room_id INTEGER NOT NULL,  -- PostgreSQL の rooms.id
  network TEXT    NOT NULL,  -- IPv4 アドレス、または IPv6 の先頭 64 ビット
  seen_at TEXT    NOT NULL,  -- 最後に報告を受けた時刻（UTC ISO8601）
  PRIMARY KEY (room_id, network)
);
