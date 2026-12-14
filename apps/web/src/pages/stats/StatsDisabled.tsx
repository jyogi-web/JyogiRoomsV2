// 統計機能が管理画面で無効にされているときの表示（旧システムの stats/disabled）
import { Link } from "react-router";

export function StatsDisabled() {
  return (
    <div className="space-y-6 px-4 py-6 md:px-8">
      <div className="card mx-auto max-w-lg p-10 text-center">
        <div className="mb-4 text-6xl">🚧</div>
        <h1 className="mb-2 text-2xl font-bold text-gray-800">現在工事中です</h1>
        <p className="text-gray-600">
          統計・ランキング機能は一時的に利用できません。
          <br />
          しばらくお待ちください。
        </p>
        <div className="mt-6">
          <Link to="/" className="btn btn-secondary text-sm">
            ホームに戻る
          </Link>
        </div>
      </div>
    </div>
  );
}
