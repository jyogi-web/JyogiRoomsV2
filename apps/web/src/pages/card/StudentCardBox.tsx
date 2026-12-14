// 学生証の見た目の枠（登録済みカードと、読み取り結果の確認で共通して使う）
import type { ReactNode } from "react";
import { Icon } from "../../components/Icons.tsx";

export function StudentCardBox({
  studentName,
  studentId,
  headerRight,
  footer,
}: {
  studentName: string | null;
  studentId: string | null;
  headerRight?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50 p-5">
      <div className="mb-4 flex items-start justify-between">
        <div className="flex items-center gap-2">
          <Icon name="card" className="h-5 w-5 text-gray-500" />
          <span className="text-xs font-medium text-gray-500">学生証</span>
        </div>
        {headerRight}
      </div>
      {(studentName || studentId) && (
        <div className="mb-3">
          {studentName && <p className="text-base font-bold text-gray-800">{studentName}</p>}
          {studentId && <p className="text-sm text-gray-600">{studentId}</p>}
        </div>
      )}
      {footer}
    </div>
  );
}
