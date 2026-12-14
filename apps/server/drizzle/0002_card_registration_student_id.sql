-- 学生証の登録で、申請者が入力した学籍番号と読み取った学生証を照合するための列（追加のみ）
ALTER TABLE "nfc_registration_requests" ADD COLUMN "expected_student_id" varchar;--> statement-breakpoint
ALTER TABLE "nfc_registration_requests" ADD COLUMN "rejected_at" timestamp (6);