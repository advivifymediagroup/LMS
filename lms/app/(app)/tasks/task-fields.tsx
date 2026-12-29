"use client";

import { useState } from "react";
import type { Task } from "@prisma/client";
import { toIso } from "@/lib/leave-days";
import { TASK_FIELDS } from "@/lib/team-config";

const STATUSES = [["TODO", "To do"], ["DOING", "In progress"], ["REVIEW", "In review"], ["DONE", "Done"]] as const;

type Team = { id: number; name: string; users: { id: number; name: string }[] };

/** Fields shared by the new-task and edit-task forms. The extra fields change with the chosen team. */
export function TaskFields({ teams, task, defaultTeam, defaultAssignee, canAssignOthers }: {
  teams: Team[];
  task?: Task;
  defaultTeam?: number;
  defaultAssignee?: number;
  canAssignOthers: boolean;
}) {
  const savedTeam = String(task?.departmentId ?? defaultTeam ?? "");
  const [teamId, setTeamId] = useState(savedTeam);
  // React resets the form after every save. A `value` select would then show the first team, so the
  // team is a defaultValue like the other fields, and the extra fields follow it back on reset.
  const followReset = (el: HTMLSelectElement) => {
    const form = el.form, back = () => setTeamId(savedTeam);
    form?.addEventListener("reset", back);
    return () => form?.removeEventListener("reset", back);
  };
  // Keep team and assignee in step: picking a person picks their team, changing the team drops someone from another one.
  const pickTeam = (el: HTMLSelectElement) => {
    setTeamId(el.value);
    const who = el.form!.elements.namedItem("assigneeId") as HTMLSelectElement;
    if (who.value && !teams.find((t) => String(t.id) === el.value)?.users.some((u) => String(u.id) === who.value)) who.value = "";
  };
  const pickPerson = (el: HTMLSelectElement) => {
    const team = teams.find((t) => t.users.some((u) => String(u.id) === el.value));
    if (!team) return;
    (el.form!.elements.namedItem("departmentId") as HTMLSelectElement).value = String(team.id);
    setTeamId(String(team.id));
  };
  const extra = TASK_FIELDS[teams.find((t) => String(t.id) === teamId)?.name ?? ""] ?? [];
  const values = (task?.fields ?? {}) as Record<string, string>;
  return (
    <>
      <div>
        <label className="label" htmlFor="title">Title</label>
        <input className="input" id="title" name="title" required minLength={3} maxLength={200} defaultValue={task?.title} />
      </div>
      <div>
        <label className="label" htmlFor="description">Details (optional)</label>
        <textarea className="input" id="description" name="description" rows={3} maxLength={5000} defaultValue={task?.description ?? ""} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="departmentId">Team</label>
          <select className="input" id="departmentId" name="departmentId" required ref={followReset} defaultValue={savedTeam} onChange={(e) => pickTeam(e.target)}>
            <option value="" disabled>Choose…</option>
            {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="assigneeId">Assignee</label>
          {/* Grouped by team; the server checks the assignee belongs to the chosen team. */}
          <select className="input" id="assigneeId" name="assigneeId" defaultValue={task?.assigneeId ?? defaultAssignee ?? ""} onChange={(e) => pickPerson(e.target)}>
            <option value="">Unassigned</option>
            {teams.map((t) => (
              <optgroup key={t.id} label={t.name}>
                {t.users.filter((u) => canAssignOthers || u.id === defaultAssignee).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="priority">Priority</label>
          <select className="input" id="priority" name="priority" defaultValue={task?.priority ?? "MED"}>
            <option value="HIGH">High</option>
            <option value="MED">Medium</option>
            <option value="LOW">Low</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="dueDate">Due date</label>
          <input className="input" id="dueDate" name="dueDate" type="date" defaultValue={task?.dueDate ? toIso(task.dueDate) : ""} />
        </div>
        <div>
          <label className="label" htmlFor="status">Status</label>
          <select className="input" id="status" name="status" defaultValue={task?.status ?? "TODO"}>
            {STATUSES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="kind">Kind</label>
          <input className="input" id="kind" name="kind" list="task-kinds" maxLength={40} placeholder="Task" defaultValue={task?.kind ?? ""} />
          <datalist id="task-kinds">
            {["Task", "Project task", "Review", "Meeting", "Admin", "Onboarding", "Training"].map((k) => <option key={k} value={k} />)}
          </datalist>
        </div>
      </div>
      {extra.length > 0 && (
        <fieldset className="grid gap-3 rounded-[10px] border border-gray-200 p-3.5 sm:grid-cols-2">
          <legend className="eyebrow px-1">{teams.find((t) => String(t.id) === teamId)?.name} details</legend>
          {extra.map((fd) => (
            <div key={fd.key}>
              <label className="label" htmlFor={`f_${fd.key}`}>{fd.label}</label>
              {fd.type === "select" ? (
                <select className="input" id={`f_${fd.key}`} name={`f_${fd.key}`} defaultValue={values[fd.key] ?? ""}>
                  <option value="">—</option>
                  {fd.options.map((o) => <option key={o}>{o}</option>)}
                </select>
              ) : (
                <input className="input" id={`f_${fd.key}`} name={`f_${fd.key}`} type={fd.type} step={fd.type === "number" ? "any" : undefined} defaultValue={values[fd.key] ?? ""} />
              )}
            </div>
          ))}
        </fieldset>
      )}
    </>
  );
}
