"use client";

import { useState, type FormEvent } from "react";
import type { createAdminService } from "@/modules/admin/service";
import type { listUnitUsers } from "@/modules/auth/repository";
import type { ChangeAccount, ManagedRole } from "@/modules/admin/contract";
import { button, card, dateLabel, errorMessage, field, intakeApi, jsonRequest, link, useIntake } from "../intake/client";

type Service = ReturnType<typeof createAdminService>;
type Unit = Awaited<ReturnType<Service["readUnit"]>>;
type Users = NonNullable<Awaited<ReturnType<typeof listUnitUsers>>>;
type Account = Users["data"][number];
type Audit = Awaited<ReturnType<Service["listAudit"]>>;

const roles = { INTAKE: "Tiếp nhận", VERIFIER: "Xác minh", PROCESSOR: "Xử lý hồ sơ", APPROVER: "Phê duyệt", ADMIN: "Quản trị" } as const;
const auditLabels: Record<string, string> = {
  ADMIN_ACCOUNT_CREATED: "Tạo tài khoản", ADMIN_ACCOUNT_RENAMED: "Đổi tên hiển thị",
  ADMIN_ACCOUNT_LOCKED: "Khóa tài khoản", ADMIN_ACCOUNT_UNLOCKED: "Mở khóa tài khoản",
  ADMIN_ROLE_GRANTED: "Cấp vai trò", ADMIN_ROLE_REVOKED: "Thu hồi vai trò",
  ADMIN_UNIT_UPDATED: "Cập nhật đơn vị", AUTH_DEMO_PASSWORD_ROTATED: "Đổi mật khẩu cục bộ",
};

function useSave() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function save(path: string, request: RequestInit, onSaved: () => void) {
    setError("");
    setPending(true);
    try {
      await intakeApi(path, request);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }
  return { pending, error, save };
}

function loadState(result: { error?: string } | undefined, refresh: () => void, label: string) {
  if (!result) return <p role="status" className={card}>Đang tải {label}…</p>;
  if (result.error) return <div className={card}><p role="alert" className="text-danger">{result.error}</p>
    <button type="button" onClick={refresh} className={link + " mt-2"}>Thử lại</button></div>;
}

function AccountForm({ account, delegable, onSaved, onCancel }: {
  account?: Account; delegable: ManagedRole[]; onSaved: (message: string, restart?: boolean) => void; onCancel: () => void;
}) {
  const { pending, error, save } = useSave();

  function change(input: ChangeAccount, message: string) {
    if (!account) return;
    void save(`/admin/users/${account.id}`, jsonRequest("PATCH", input), () => onSaved(message));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const displayName = String(form.get("displayName") ?? "");
    if (account) change({ action: "RENAME", displayName, expectedVersion: account.version }, "Đã cập nhật tài khoản.");
    else void save("/admin/users", jsonRequest("POST", {
      displayName, username: form.get("username"), password: form.get("password"),
    }), () => onSaved("Đã tạo tài khoản. Cần cấp vai trò trước khi tài khoản có thể đăng nhập.", true));
  }

  const isAdmin = account?.roles.includes("ADMIN");
  const canUnlock = account?.roles.every((role) => delegable.some((allowed) => role === allowed));
  return <section className={card + " space-y-3"} aria-label={account ? "Cập nhật tài khoản" : "Tạo tài khoản"}>
    <h2 className="text-lg font-semibold wrap-anywhere">{account ? account.displayName : "Tạo tài khoản"}</h2>
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={pending} className="space-y-3">
        {!account && <label className="block text-sm font-semibold">Tên đăng nhập
          <input name="username" defaultValue="demo." required maxLength={64} className={field} autoComplete="off" />
        </label>}
        <label className="block text-sm font-semibold">Tên hiển thị
          <input name="displayName" defaultValue={account?.displayName} required maxLength={120} className={field} />
        </label>
        {!account && <label className="block text-sm font-semibold">Mật khẩu ban đầu
          <input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} className={field} />
        </label>}
        <button className={button}>{account ? "Lưu tên hiển thị" : "Tạo tài khoản"}</button>
      </fieldset>
    </form>
    {account && <div className="flex flex-wrap items-center gap-3 border-t border-outline pt-3">
      {(!account.locked || canUnlock) && <button type="button" className={button} disabled={pending} onClick={() => {
        if (!account.locked && !window.confirm("Khóa tài khoản và kết thúc mọi phiên đăng nhập của tài khoản này?")) return;
        change({ action: account.locked ? "UNLOCK" : "LOCK", expectedVersion: account.version },
          account.locked ? "Đã mở khóa tài khoản." : "Đã khóa tài khoản.");
      }}>{account.locked ? "Mở khóa tài khoản" : "Khóa tài khoản"}</button>}
      {account.locked && !canUnlock && <p className="text-sm text-muted">{isAdmin ? "Tài khoản quản trị đã khóa cần được xử lý cục bộ." :
        "Bạn chưa có đủ vai trò để mở khóa tài khoản này."}</p>}
      {!isAdmin && delegable.map((role) => {
        const assigned = account.roles.includes(role);
        return <button key={role} type="button" disabled={pending} className={link} onClick={() => {
          if (assigned && !window.confirm(`Thu hồi quyền ${roles[role].toLowerCase()}?`)) return;
          change({ action: assigned ? "REVOKE_ROLE" : "GRANT_ROLE", role, expectedVersion: account.version },
            assigned ? "Đã thu hồi vai trò." : "Đã cấp vai trò.");
        }}>{assigned ? "Thu hồi" : "Cấp"} {roles[role].toLowerCase()}</button>;
      })}
    </div>}
    {pending && <p role="status">Đang lưu…</p>}
    {error && <p role="alert" className="text-danger">{error}</p>}
    <button type="button" disabled={pending} className={link} onClick={onCancel}>Đóng biểu mẫu</button>
  </section>;
}

function Accounts({ delegable }: { delegable: ManagedRole[] }) {
  const [cursor, setCursor] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const result = useIntake<Users>("/admin/users" + (cursor ? "?cursor=" + cursor : ""), revision);
  const users = result?.data;
  const selected = users?.data.find(({ id }) => id === editing);
  const refresh = () => { setEditing(null); setRevision((value) => value + 1); };

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Danh sách tài khoản</h2>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={link} onClick={refresh}>Tải lại</button>
        <button type="button" className={button} onClick={() => setEditing("new")}>Thêm tài khoản</button>
      </div>
    </div>
    {status && <p role="status">{status}</p>}
    {(editing === "new" || selected) && <AccountForm key={editing} account={selected} delegable={delegable}
      onCancel={() => setEditing(null)} onSaved={(message, restart) => {
        setStatus(message);
        if (restart) setCursor(null);
        refresh();
      }} />}
    {loadState(result, refresh, "tài khoản")}
    {users && <div className={card + " overflow-x-auto"}>
      {users.data.length ? <table className="w-full min-w-128 text-left text-sm">
        <thead><tr className="border-b border-outline text-muted">
          <th scope="col" className="p-2">Tài khoản</th><th scope="col" className="p-2">Vai trò</th>
          <th scope="col" className="p-2">Trạng thái</th><th scope="col" className="p-2">Thao tác</th>
        </tr></thead>
        <tbody className="divide-y divide-outline">{users.data.map((user) => <tr key={user.id}>
          <th scope="row" className="p-2 wrap-anywhere">{user.displayName}</th>
          <td className="p-2">{user.roles.map((role) => roles[role]).join(", ") || "Chưa phân vai"}</td>
          <td className="p-2">{user.locked ? "Đã khóa" : "Đang hoạt động"}</td>
          <td className="p-2">{user.protected ? "—" : <button type="button" className={link} onClick={() => setEditing(user.id)}
            aria-label={`Sửa ${user.displayName}`}>Sửa</button>}</td>
        </tr>)}</tbody>
      </table> : <p>Không có tài khoản trên trang này.</p>}
      <Pagination cursor={cursor} next={users.page.nextCursor} choose={(value) => { setEditing(null); setCursor(value); }} />
    </div>}
  </div>;
}

function UnitForm({ unit, refresh }: { unit: Unit; refresh: () => void }) {
  const { pending, error, save } = useSave();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save("/admin/unit", jsonRequest("PATCH", { expectedVersion: unit.version,
      name: form.get("name"), address: String(form.get("address")).trim() || null,
      phone: String(form.get("phone")).trim() || null,
    }), refresh);
  }
  return <form onSubmit={submit} className={card + " space-y-3"}>
    <h2 className="text-lg font-semibold">Thông tin đơn vị</h2>
    <fieldset disabled={pending} className="space-y-3">
      <label className="block text-sm font-semibold">Tên đơn vị<input className={field} name="name" defaultValue={unit.name} required maxLength={120} /></label>
      <label className="block text-sm font-semibold">Địa chỉ mô phỏng<input className={field} name="address" defaultValue={unit.addressMock ?? ""} maxLength={240} /></label>
      <label className="block text-sm font-semibold">Điện thoại mô phỏng<input className={field} name="phone" type="tel" defaultValue={unit.contactPhoneMock ?? ""} maxLength={30} /></label>
      <button className={button}>Lưu thông tin đơn vị</button>
    </fieldset>
    {pending && <p role="status">Đang lưu…</p>}
    {error && <p role="alert" className="text-danger">{error}</p>}
  </form>;
}

function Pagination({ cursor, next, choose }: { cursor: string | null; next: string | null; choose: (value: string | null) => void }) {
  return (cursor || next) && <nav aria-label="Phân trang" className="mt-3 flex gap-4 text-sm">
    {cursor && <button type="button" className={link} onClick={() => choose(null)}>Trang đầu</button>}
    {next && <button type="button" className={link} onClick={() => choose(next)}>Trang sau</button>}
  </nav>;
}

function AuditList() {
  const [cursor, setCursor] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const result = useIntake<Audit>("/audit-logs" + (cursor ? "?cursor=" + cursor : ""), revision);
  const entries = result?.data;
  const refresh = () => setRevision((value) => value + 1);
  return <section className="space-y-3">
    <h2 className="text-lg font-semibold">Nhật ký quản trị</h2>
    {loadState(result, refresh, "nhật ký")}
    {entries && <div className={card}>
      {entries.data.length ? <ul className="divide-y divide-outline">
        {entries.data.map((entry) => <li key={entry.id} className="space-y-1 py-3 text-sm wrap-anywhere">
          <p className="font-semibold">{auditLabels[entry.action] ?? "Cập nhật quản trị"} · <time dateTime={entry.occurredAt}>{dateLabel(entry.occurredAt)}</time></p>
          <p>Mã {entry.entityType === "User" ? "tài khoản" : "đơn vị"} {entry.entityId}</p>
          <p>Mã người thực hiện {entry.actorUserId ?? "Vận hành cục bộ"}</p>
          <p className="text-muted">Mã yêu cầu {entry.requestId}{entry.newVersion !== null && ` · Phiên bản ${entry.newVersion}`}</p>
        </li>)}
      </ul> : <p>Chưa có hoạt động quản trị trong đơn vị.</p>}
      <Pagination cursor={cursor} next={entries.page.nextCursor} choose={setCursor} />
    </div>}
  </section>;
}

const sections = { accounts: "Tài khoản", unit: "Đơn vị", audit: "Nhật ký" } as const;

export function AdminWorkspace() {
  const [section, setSection] = useState<keyof typeof sections>("accounts");
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState(false);
  const result = useIntake<{ data: Unit }>("/admin/unit", revision);
  const unit = result?.data?.data;
  const refresh = () => setRevision((value) => value + 1);

  return <div className="space-y-4">
    {loadState(result, refresh, "quyền quản trị")}
    {unit && <>
      <p className="text-muted">{unit.name}</p>
      <nav aria-label="Mục quản trị" className="flex flex-wrap gap-4 text-sm font-semibold">
        {(Object.keys(sections) as (keyof typeof sections)[]).map((value) =>
          <button key={value} type="button" className={link} aria-pressed={section === value} onClick={() => setSection(value)}>{sections[value]}</button>)}
      </nav>
      {section === "accounts" && <Accounts delegable={unit.delegableRoles} />}
      {section === "unit" && <>
        {saved && <p role="status">Đã lưu thông tin đơn vị.</p>}
        <UnitForm key={unit.version} unit={unit} refresh={() => { setSaved(true); refresh(); }} />
      </>}
      {section === "audit" && <AuditList />}
    </>}
  </div>;
}
