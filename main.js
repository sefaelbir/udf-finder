const { app, BrowserWindow, ipcMain, dialog, nativeTheme } = require("electron");
const path = require("path");
const net = require("net");

let mainWindow;
let splash;
let serverPort = null;

function waitForServer(port, host = "127.0.0.1", timeout = 20000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    (function check() {
      const socket = net.createConnection(port, host);
      socket.on("connect", () => {
        socket.end();
        resolve();
      });
      socket.on("error", () => {
        if (Date.now() - start > timeout) {
          reject(new Error("Timeout: server not available"));
        } else {
          setTimeout(check, 500);
        }
      });
    })();
  });
}

function createSplash() {
  splash = new BrowserWindow({
    width: 1200,
    height: 800,
    frame: false,
    resizable: false,
    transparent: false,
    show: true,
  });
  splash.loadFile(path.join(__dirname, "public/splash.html"));
}

function createMain(port) {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });

  mainWindow.loadURL(`http://localhost:${port}`);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// Single-instance lock: if another instance is already running, focus it and quit
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    // Open splash screen
    createSplash();

    // Start Express backend — OS assigns a free port automatically
    const { start } = require("./app.js");
    serverPort = await start();

    // Wait until server is ready (defensive check)
    await waitForServer(serverPort);

    // Close splash, open main window
    if (splash) splash.close();
    createMain(serverPort);
  });
}

// IPC: Directory chooser
ipcMain.handle("choose-dir", async () => {
  const result = await dialog.showOpenDialog({
    properties: ["openDirectory"],
  });
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

// IPC: Quick Look — opens a preview window
ipcMain.handle("quick-look", (_evt, filePath) => {
  if (!filePath || !serverPort) return;

  const previewWin = new BrowserWindow({
    width: 680,
    height: 780,
    minWidth: 420,
    minHeight: 300,
    title: path.basename(filePath),
    titleBarStyle: "hiddenInset",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
    parent: mainWindow || undefined,
    show: false,
  });

  previewWin.loadURL(
    `http://localhost:${serverPort}/preview-window?path=${encodeURIComponent(filePath)}`
  );
  previewWin.once("ready-to-show", () => previewWin.show());
  previewWin.setMenuBarVisibility(false);
});

// IPC: Theme source (light | dark | system)
ipcMain.handle("set-theme-source", (_evt, themeSource) => {
  if (["light", "dark", "system"].includes(themeSource)) {
    nativeTheme.themeSource = themeSource;
  }
  return nativeTheme.shouldUseDarkColors;
});