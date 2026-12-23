import { app, Menu, type MenuItemConstructorOptions as Item } from 'electron';
import type { MenuCommand } from './api';

export function buildMenu(send: (c: MenuCommand) => void): void {
  const cmd = (label: string, c: MenuCommand, accelerator?: string): Item => ({ id: c, label, accelerator, click: () => send(c) });
  const sep: Item = { type: 'separator' };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: app.name, submenu: [{ role: 'about' }, sep, cmd('Settings…', 'settings', 'Cmd+,'), sep, { role: 'services' }, sep, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, sep, { role: 'quit' }] },
    { label: 'File', submenu: [cmd('Open…', 'open', 'Cmd+O'), { role: 'recentDocuments', submenu: [{ role: 'clearRecentDocuments' }] }, sep, cmd('Save…', 'save', 'Cmd+S'), cmd('Export…', 'export', 'Cmd+E'), sep, { role: 'close' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [cmd('Present', 'present', 'Cmd+Shift+P'), cmd('Frame Object', 'frame'), cmd('Screenshot', 'screenshot'), sep, { role: 'togglefullscreen', accelerator: 'Cmd+Ctrl+F' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as Item])] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [cmd('AeroLab Help', 'help'), cmd('Accuracy on This Mac', 'validation')] },
  ]));
}
