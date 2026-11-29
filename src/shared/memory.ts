export interface MemoryFile {
  path: string;
  bytes: number;
  preview: string | null;
  truncated: boolean;
}

export interface MemoryIndex {
  enabled: boolean;
  files: MemoryFile[];
}

export interface MemoryCommit {
  sha: string;
  message: string;
  timestamp: string;
  author: string | null;
}
