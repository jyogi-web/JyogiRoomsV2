import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-24 text-center">
      <p className="text-5xl">🚪</p>
      <h1 className="mt-4 text-xl font-bold text-gray-800">ページが見つかりません</h1>
      <Link to="/" className="btn btn-primary mt-6">
        ホームへ戻る
      </Link>
    </div>
  );
}
