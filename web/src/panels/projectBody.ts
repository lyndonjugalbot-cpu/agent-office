import type { EditProjectBody, Project } from '@agent-office/shared';

/** The edit request: `folderPath` goes along only when the folder changed, so a rename works while the old folder is missing. */
export function editProjectBody(project: Project, v: { name: string; brief: string; folderPath: string }): EditProjectBody {
  return { name: v.name, brief: v.brief, ...(v.folderPath !== project.folderPath ? { folderPath: v.folderPath } : {}) };
}
