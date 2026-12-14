-- 旧システム（Rails）へ切り戻すときに使う SQL
--
-- V2 は部室状況を room_sessions / room_visits から直接求め、room_statuses は更新しない。
-- 旧システムは room_statuses を表示に使うため、切り戻す前にこの SQL で最新の状態に作り直す。
-- 入退室・開閉室の記録（room_sessions / room_visits）は変更しない。
BEGIN;

UPDATE room_statuses rs
SET is_open = s.id IS NOT NULL,
    opened_at = s.opened_at,
    opened_by_id = s.opened_by_id,
    occupants = COALESCE(o.occupants, '[]'::jsonb),
    occupant_count = COALESCE(o.occupant_count, 0),
    updated_at = now() AT TIME ZONE 'UTC'
FROM rooms r
LEFT JOIN room_sessions s ON s.room_id = r.id AND s.closed_at IS NULL
LEFT JOIN LATERAL (
  SELECT
    jsonb_agg(
      jsonb_build_object(
        'user_id', v.user_id,
        'display_name', u.display_name,
        -- 旧システムと同じく日本時間の ISO 8601 形式で保存する
        'entered_at', to_char(v.entered_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD"T"HH24:MI:SS"+09:00"')
      )
      ORDER BY v.entered_at
    ) AS occupants,
    count(*)::int AS occupant_count
  FROM room_visits v
  JOIN users u ON u.id = v.user_id
  WHERE v.room_id = r.id AND v.exited_at IS NULL
) o ON true
WHERE rs.room_id = r.id;

COMMIT;
