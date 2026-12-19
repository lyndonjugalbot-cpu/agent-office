import type { Project } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { editProjectBody } from '../src/panels/projectBody';

const project: Project = { id: 1, name: 'A', folderPath: '/x/a', brief: '', createdAt: '', folderExists: false, hasGit: false };

describe('editProjectBody', () => {
  it('omits folderPath when the folder is unchanged', () =>
    expect(editProjectBody(project, { name: 'B', brief: 'b', folderPath: '/x/a' })).toEqual({ name: 'B', brief: 'b' }));
  it('sends folderPath when it changed', () =>
    expect(editProjectBody(project, { name: 'A', brief: '', folderPath: '/x/b' })).toEqual({ name: 'A', brief: '', folderPath: '/x/b' }));
});
