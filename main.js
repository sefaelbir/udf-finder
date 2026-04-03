const { app, BrowserWindow, ipcMain, dialog, nativeTheme } = require("electron");
const path = require("path");
const net = require("net");

let mainWindow;
let splash;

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

function createMain() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });

  mainWindow.loadURL("http://localhost:4444");
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  // Open splash screen
  createSplash();

  // Start Express backend
  require("./app.js");

  // Wait until server is ready
  await waitForServer(4444);

  // Close splash, open main window
  if (splash) splash.close();
  createMain();
});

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

// IPC: Theme source (light | dark | system)
ipcMain.handle("set-theme-source", (_evt, themeSource) => {
  if (["light", "dark", "system"].includes(themeSource)) {
    nativeTheme.themeSource = themeSource;
  }
  return nativeTheme.shouldUseDarkColors;
});