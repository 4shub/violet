export const contextMenuChannel = 'context-menu:open';

export interface ContextMenuRequest {
  x: number;
  y: number;
  items: { label: string; disabled?: boolean }[];
}
