// 予約の各画面の見出し（カレンダーに戻る矢印つき）
import { Link } from "react-router";
import { Icon } from "../../components/Icons.tsx";

export function BackHeader({ backTo, title }: { backTo: string; title: string }) {
  return (
    <div className="mb-6 flex items-center">
      <Link
        to={backTo}
        className="mr-4 text-gray-500 hover:text-gray-700"
        aria-label="カレンダーに戻る"
      >
        <Icon name="arrowLeft" className="h-6 w-6" />
      </Link>
      <h1 className="text-2xl font-bold text-gray-800">{title}</h1>
    </div>
  );
}
