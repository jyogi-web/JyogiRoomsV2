// アップデート情報の追加・編集（旧システムの admin/app_updates/new・edit・_form を移植したもの）
// /admin/app-updates/new で追加、/admin/app-updates/:id/edit で編集。開発者のみ
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { api, call } from "../../lib/api.ts";
import { jstDateString } from "../../lib/format.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import { DeveloperOnly } from "./AdminParts.tsx";
import { adminKeys, useAdminAppUpdatesQuery } from "./queries.ts";

interface AppUpdateValue {
  title: string;
  description: string;
  releasedOn: string;
}

export function AdminAppUpdateFormPage() {
  const { id } = useParams();

  return (
    <DeveloperOnly>
      <div className="space-y-6">
        <h2 className="text-xl font-bold text-gray-800">
          {id ? "アップデート情報を編集" : "アップデート情報を追加"}
        </h2>
        {id ? (
          <EditAppUpdate key={id} id={Number(id)} />
        ) : (
          <AppUpdateForm
            key="new"
            initial={{ title: "", description: "", releasedOn: jstDateString() }}
          />
        )}
      </div>
    </DeveloperOnly>
  );
}

/** 編集対象を取得してからフォームを表示する（1件だけ取得する API はないため、一覧から探す） */
function EditAppUpdate({ id }: { id: number }) {
  const appUpdates = useAdminAppUpdatesQuery();

  return (
    <QueryState query={appUpdates}>
      {(data) => {
        const target = data.appUpdates.find((update) => update.id === id);
        return target ? (
          <AppUpdateForm id={id} initial={target} />
        ) : (
          <div className="card p-8 text-center text-gray-500">アップデート情報が見つかりません</div>
        );
      }}
    </QueryState>
  );
}

const fieldClass =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary focus:outline-none";

/** id があれば編集、なければ新規追加 */
function AppUpdateForm({ id, initial }: { id?: number; initial: AppUpdateValue }) {
  const navigate = useNavigate();
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [releasedOn, setReleasedOn] = useState(initial.releasedOn);

  const isEdit = id !== undefined;
  const save = useApiMutation({
    mutationFn: async (value: AppUpdateValue) => {
      if (isEdit) {
        await call(
          api.api.admin["app-updates"][":id"].$patch({ param: { id: String(id) }, json: value }),
        );
      } else {
        await call(api.api.admin["app-updates"].$post({ json: value }));
      }
    },
    successMessage: (_, value) => `「${value.title}」を${isEdit ? "更新" : "追加"}しました`,
    invalidate: [adminKeys.appUpdates],
    onSuccess: () => void navigate("/admin/app-updates"),
  });

  return (
    <form
      className="card space-y-4 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ title, description, releasedOn });
      }}
    >
      <div>
        <label htmlFor="app-update-title" className="mb-1 block text-sm font-medium text-gray-700">
          タイトル
        </label>
        <input
          id="app-update-title"
          type="text"
          required
          maxLength={255}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="例: 入退室ログ機能を追加"
          className={fieldClass}
        />
      </div>

      <div>
        <label
          htmlFor="app-update-description"
          className="mb-1 block text-sm font-medium text-gray-700"
        >
          説明
        </label>
        <textarea
          id="app-update-description"
          required
          rows={5}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="更新内容の詳細を記入"
          className={fieldClass}
        />
      </div>

      <div>
        <label
          htmlFor="app-update-released-on"
          className="mb-1 block text-sm font-medium text-gray-700"
        >
          更新日
        </label>
        <input
          id="app-update-released-on"
          type="date"
          required
          value={releasedOn}
          onChange={(e) => setReleasedOn(e.target.value)}
          className={`${fieldClass} !w-auto`}
        />
      </div>

      <div className="flex items-center gap-3 pt-2">
        <button type="submit" disabled={save.isPending} className="btn btn-primary text-sm">
          {isEdit ? "更新する" : "追加する"}
        </button>
        <Link
          to="/admin/app-updates"
          className="text-sm font-medium text-gray-500 hover:text-gray-700"
        >
          キャンセル
        </Link>
      </div>
    </form>
  );
}
