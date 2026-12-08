BEGIN;

CREATE TABLE "public"."auth_login_windows" (
    "key" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "window_ends_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "auth_login_windows_pkey" PRIMARY KEY ("key"),
    CONSTRAINT "auth_login_windows_attempts_check" CHECK ("attempts" > 0)
);

CREATE INDEX "auth_login_windows_window_ends_at_idx"
    ON "public"."auth_login_windows"("window_ends_at");

COMMIT;
