import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { toIso } from "@/lib/leave-days";
import { deleteUser, resetPassword, saveUser } from "../../actions";
import ConfirmDialog from "../../../confirm-dialog";
import { UserForm } from "../user-form";
import { userFormOptions } from "../options";
import { ResetPassword } from "./reset-password";

export default async function EditUserPage({ params, searchParams }: PageProps<"/admin/users/[id]">) {
  const me = await requireUser(["ADMIN"]);
  const id = Number((await params).id);
  const { error } = await searchParams;
  const user = Number.isInteger(id) ? await db.user.findUnique({ where: { id } }) : null;
  if (!user) notFound();
  const { departments, managers } = await userFormOptions();
  return (
    <div className="space-y-4">
      <Link href="/admin/users" className="text-sm text-brand-600">← Users</Link>
      <h1 className="h1">{user.name} <span className="text-base font-normal text-gray-500">{user.employeeId}</span></h1>
      {typeof error === "string" && <p className="error">{error}</p>}
      <UserForm
        user={{ ...user, joiningDate: toIso(user.joiningDate), internshipEndDate: user.internshipEndDate && toIso(user.internshipEndDate) }}
        departments={departments}
        managers={managers.filter((m) => m.id !== user.id)}
        action={saveUser.bind(null, user.id)}
      />
      <ResetPassword action={resetPassword.bind(null, user.id)} />
      <div className="flex flex-wrap items-center gap-3">
        <Link className="btn" href={`/admin/balances?userId=${user.id}`}>View / adjust balances</Link>
        {user.id !== me.id && (
          <ConfirmDialog
            title={`Delete ${user.name}?`}
            description="This permanently removes the user and their leave balance. It only works for someone with no leave requests, tasks, reports or other work history; anyone else should be deactivated instead. This can't be undone."
            confirmText="Delete user"
            triggerText="Delete user"
            triggerClassName="btn border-red-200 text-red-600 hover:bg-red-50"
            action={deleteUser.bind(null, user.id)}
          />
        )}
      </div>
    </div>
  );
}
export const metadata = { title: "Edit user" };
