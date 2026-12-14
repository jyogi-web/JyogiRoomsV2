# Jyogi Rooms

福岡工業大学 情報技術研究部（じょぎ）の部室管理システム

学生証を利用した入退室管理や、部室の開閉状況、鍵の所持者、
予約状況などをWebとDiscordから確認できます

## 開発背景

じょぎでは、3つの部室に設置された学生証リーダーと、
Webアプリケーション、Discordを連携させて部室の利用状況を管理しています

従来の[JyogiRooms](https://github.com/jyogi-web/JyogiRooms)では、
Ruby on Railsの保守やオンプレミス環境の管理が
メンテナーの負担となっていました

大学の部活動という性質上、卒業や世代交代によって
開発者や運用担当者は定期的に変わります

今後も継続して開発・運用できるよう、既存の機能とデータを
引き継ぎながらシステムを再構築しています

## 関連資料

| 資料 | 内容 |
| --- | --- |
| [REQUIREMENTS.md](./REQUIREMENTS.md) | 機能要件・業務ルール・システムに求められる仕様 |
| [CLAUDE.md](./CLAUDE.md) | AIを利用した開発における方針・規約 |
| [旧JyogiRooms](https://github.com/jyogi-web/JyogiRooms) | リプレイス前の実装 |