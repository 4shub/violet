export type SidebarDisplay = 'projects' | 'single';

export interface Project {
  id: string;
  name: string;
  directory: string;
  device: 'current';
  conversationIds: string[];
  createdAt: string;
}

export interface NewProject {
  name: string;
  directory: string;
}

export function defaultProjectName(directory: string) {
  const parts = directory.replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts.at(-1)?.trim() ?? '';
}

export function isSidebarDisplay(value: unknown): value is SidebarDisplay {
  return value === 'projects' || value === 'single';
}
