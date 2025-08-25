const { app, BrowserWindow, ipcMain, dialog } = require("electron");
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
  // Splash ekranı aç
  createSplash();

  // Express backend başlat
  require("./app.js");

  // Sunucu hazır olana kadar bekle
  await waitForServer(4444);

  // Splash kapat, ana pencere aç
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