export const contextMenuChannel = 'context-menu:open';

export interface ContextMenuItemRequest {
  label: string;
  disabled?: boolean;
  checked?: boolean;
  submenu?: ContextMenuItemRequest[];
}

export interface ContextMenuRequest {
  x: number;
  y: number;
  items: ContextMenuItemRequest[];
}
