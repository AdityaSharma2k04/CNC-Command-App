import { existsSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, Menu, shell } from 'electron';

function resolveIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(process.resourcesPath, 'build', 'icon.png'),
  ];
  return candidates.find((p) => existsSync(p));
}

function isExternalHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

function createMainWindow(): BrowserWindow {
  const iconPath = resolveIconPath();
  const devUrl = process.env.ELECTRON_START_URL || 'http://localhost:5173';

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#151515',
    title: 'CNC Command',
    autoHideMenuBar: true,
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  Menu.setApplicationMenu(null);

  // Toggle DevTools via Ctrl+Shift+I (Cmd+Option+I on macOS) or F12
  win.webContents.on('before-input-event', (event, input) => {
    const isDevToolsShortcut =
      input.type === 'keyDown' &&
      ((input.key.toLowerCase() === 'i' &&
        (input.control || input.meta) &&
        input.shift) ||
        input.key === 'F12');
    if (isDevToolsShortcut) {
      event.preventDefault();
      win.webContents.toggleDevTools();
    }
  });

  // Open target=_blank / window.open external http(s) links in the OS browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalHttpUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Prevent main renderer window from navigating away to arbitrary external sites
  win.webContents.on('will-navigate', (event, url) => {
    if (!app.isPackaged && url.startsWith(devUrl)) {
      return;
    }
    if (app.isPackaged && url.startsWith('file://')) {
      return;
    }
    if (isExternalHttpUrl(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  if (app.isPackaged) {
    const indexPath = path.join(
      process.resourcesPath,
      'web-dist',
      'index.html',
    );
    void win.loadFile(indexPath);
  } else {
    void win.loadURL(devUrl);
  }

  return win;
}

app.whenReady().then(() => {
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
