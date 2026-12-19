-- 部室の Wi-Fi に接続している部員の判定（Web からの入室に使う）
-- 毎分更新するため、Neon（PostgreSQL）を起動し続けないよう D1 に置く。

-- 部員の端末。1人1台
CREATE TABLE user_devices (
  user_id       INTEGER PRIMARY KEY,   -- PostgreSQL の users.id
  mac_address   TEXT    NOT NULL UNIQUE, -- 小文字のコロン区切り（例: a2:b3:c4:d5:e6:f7）
  registered_at TEXT    NOT NULL       -- UTC ISO8601
);

-- 登録済みの端末を各部室で最後に確認した時刻。上書きするため、接続の履歴は残らない
CREATE TABLE device_sightings (
  user_id INTEGER NOT NULL,
  room_id INTEGER NOT NULL,            -- PostgreSQL の rooms.id
  seen_at TEXT    NOT NULL,            -- UTC ISO8601
  PRIMARY KEY (user_id, room_id)
);
