const { app, BrowserWindow, Tray, ipcMain, Notification, Menu, session } = require('electron')
const path = require('path')

let win = null
let tray = null

const CHROME_UA =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
    app.quit()
} else {
    app.on('second-instance', () => {
        showAndFocusWindow()
    })

    app.disableHardwareAcceleration()
    app.commandLine.appendSwitch('disable-renderer-backgrounding')
    app.commandLine.appendSwitch('disable-background-timer-throttling')

    function createWindow() {
        win = new BrowserWindow({
            width: 1100,
            height: 750,
            autoHideMenuBar: true,
            webPreferences: {
                preload: path.join(__dirname, 'preload.js'),
                contextIsolation: true,
                nodeIntegration: false,
                partition: 'persist:messenger'
            }
        })

        win.setMenu(null)
        win.webContents.setUserAgent(CHROME_UA)
        win.loadURL('https://www.messenger.com')

        win.once('ready-to-show', () => {
            win.show()
        })

        // Bắt console-message từ injected script
        win.webContents.on('console-message', (event, level, message) => {
            if (message.startsWith('__MESSENGER_NOTIF__:')) {
                try {
                    const data = JSON.parse(message.substring('__MESSENGER_NOTIF__:'.length))
                    showNativeNotification(data)
                } catch (e) {
                    console.error('[Messenger-Linux] Failed to parse notification:', e)
                }
            }
        })

        win.webContents.on('did-finish-load', () => {
            injectNotificationInterceptor()
        })

        win.webContents.on('did-navigate-in-page', () => {
            injectNotificationInterceptor()
        })

        win.on('close', (e) => {
            if (!app.isQuiting) {
                e.preventDefault()
                win.hide()
            }
        })
    }

    function injectNotificationInterceptor() {
        if (!win || win.isDestroyed()) return

        const script = `
      (function() {
        if (window.__messengerNotifInjected) return;
        window.__messengerNotifInjected = true;

        var OrigNotification = window.Notification;

        function MessengerNotification(title, options) {
          options = options || {};
          try {
            console.log('__MESSENGER_NOTIF__:' + JSON.stringify({
              title: title || '',
              body: options.body || '',
              icon: options.icon || '',
              tag: options.tag || ''
            }));
          } catch(e) {}

          var self = this;
          self.title = title;
          self.body = options.body || '';
          self.icon = options.icon || '';
          self.tag = options.tag || '';
          self.close = function(){};
          self.addEventListener = function(){};
          self.removeEventListener = function(){};
          self.onclick = null;
          self.onclose = null;
          self.onerror = null;
          self.onshow = null;
          setTimeout(function() {
            if (typeof self.onshow === 'function') self.onshow();
          }, 10);
        }

        MessengerNotification.permission = 'granted';
        MessengerNotification.requestPermission = function(cb) {
          var p = Promise.resolve('granted');
          if (cb) cb('granted');
          return p;
        };
        MessengerNotification.maxActions = 0;

        Object.defineProperty(window, 'Notification', {
          value: MessengerNotification,
          writable: true,
          configurable: true
        });

        if (navigator.serviceWorker) {
          var origGetReg = navigator.serviceWorker.getRegistration;
          if (origGetReg) {
            navigator.serviceWorker.getRegistration = function() {
              return origGetReg.apply(this, arguments).then(function(reg) {
                if (reg && reg.showNotification) {
                  var origShow = reg.showNotification.bind(reg);
                  reg.showNotification = function(title, opts) {
                    opts = opts || {};
                    try {
                      console.log('__MESSENGER_NOTIF__:' + JSON.stringify({
                        title: title || '',
                        body: opts.body || '',
                        icon: opts.icon || '',
                        tag: opts.tag || ''
                      }));
                    } catch(e) {}
                    return origShow(title, opts);
                  };
                }
                return reg;
              });
            };
          }
        }

        console.log('[Messenger-Linux] Notification interceptor injected OK');
      })();
    `

        win.webContents.executeJavaScript(script).catch((err) => {
            console.error('[Messenger-Linux] Failed to inject:', err)
        })
    }

    function createTray() {
        tray = new Tray(path.join(__dirname, 'icon.png'))
        tray.setToolTip('Messenger')

        const contextMenu = Menu.buildFromTemplate([
            {
                label: 'Open',
                click: () => showAndFocusWindow()
            },
            { type: 'separator' },
            {
                label: 'Exit',
                click: () => {
                    app.isQuiting = true
                    app.quit()
                }
            }
        ])

        tray.setContextMenu(contextMenu)
        tray.on('click', () => showAndFocusWindow())
    }

    app.whenReady().then(() => {
        app.userAgentFallback = CHROME_UA

        session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(true))
        session.fromPartition('persist:messenger').setPermissionRequestHandler((wc, perm, cb) => cb(true))

        createWindow()
        createTray()
    })

    app.on('window-all-closed', (e) => e.preventDefault())
}

/* ---------------- Helpers ---------------- */

function showAndFocusWindow() {
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.setAlwaysOnTop(true)
    win.focus()
    win.setAlwaysOnTop(false)
}

function showNativeNotification(data) {
    const notif = new Notification({
        title: data.title || 'Messenger',
        body: data.body || '',
        icon: path.join(__dirname, 'icon.png'),
        urgency: 'normal'
    })

    notif.on('click', () => showAndFocusWindow())
    notif.on('action', () => showAndFocusWindow())
    notif.show()
    console.log('[Messenger-Linux] Native notification:', data.title, '-', data.body)
}

/* ---------------- IPC ---------------- */

ipcMain.on('badge', (event, count) => {
    if (tray && !tray.isDestroyed()) {
        tray.setToolTip(count > 0 ? `Messenger (${count})` : 'Messenger')
    }
})
