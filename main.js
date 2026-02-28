const { app, BrowserWindow, Tray, ipcMain, Notification, Menu, session } = require('electron')
const path = require('path')

let win = null
let tray = null

// User Agent giống Chrome Linux
const CHROME_UA =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

// Ngăn chặn mở nhiều instance
const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
    // Nếu đã có instance khác đang chạy, thoát ngay
    app.quit()
} else {
    // Khi có instance thứ 2 cố mở, focus vào instance đầu tiên
    app.on('second-instance', (event, commandLine, workingDirectory) => {
        if (win) {
            if (win.isMinimized()) win.restore()
            if (!win.isVisible()) win.show()
            win.focus()
        }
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

        // Inject notification interceptor vào page context mỗi khi page load
        win.webContents.on('did-finish-load', () => {
            injectNotificationInterceptor()
        })

        // Re-inject khi navigate trong page (SPA)
        win.webContents.on('did-navigate-in-page', () => {
            injectNotificationInterceptor()
        })

        // Hide khi bấm nút X (không thoát)
        win.on('close', (e) => {
            if (!app.isQuiting) {
                e.preventDefault()
                win.hide()
            }
        })
    }

    /**
     * Inject script trực tiếp vào page context (bypass contextIsolation)
     * để bắt Notification API mà Messenger gọi.
     */
    function injectNotificationInterceptor() {
        if (!win || win.isDestroyed()) return

        const script = `
      (function() {
        // Tránh inject nhiều lần
        if (window.__messengerNotifInjected) return;
        window.__messengerNotifInjected = true;

        const OrigNotification = window.Notification;

        // Override Notification constructor
        function MessengerNotification(title, options) {
          options = options || {};
          window.postMessage({
            type: '__messenger_notification__',
            title: title || '',
            body: options.body || '',
            icon: options.icon || '',
            tag: options.tag || '',
            data: options.data || null
          }, '*');

          // Tạo notification gốc nhưng silent (để Messenger không báo lỗi)
          try {
            return new OrigNotification(title, Object.assign({}, options, { silent: true }));
          } catch(e) {
            // Fallback: trả về object giả nếu Notification gốc fail
            return {
              close: function(){},
              addEventListener: function(){},
              removeEventListener: function(){},
              onclick: null,
              onclose: null,
              onerror: null,
              onshow: null,
              title: title,
              body: options.body || ''
            };
          }
        }

        // Copy static properties từ Notification gốc
        MessengerNotification.permission = 'granted';
        MessengerNotification.requestPermission = function(callback) {
          var p = Promise.resolve('granted');
          if (callback) callback('granted');
          return p;
        };
        MessengerNotification.maxActions = OrigNotification.maxActions || 0;
        MessengerNotification.prototype = OrigNotification.prototype;

        Object.defineProperty(window, 'Notification', {
          value: MessengerNotification,
          writable: true,
          configurable: true
        });

        // Intercept ServiceWorker showNotification (nếu Messenger dùng SW)
        if (navigator.serviceWorker) {
          var origGetRegistration = navigator.serviceWorker.getRegistration;
          if (origGetRegistration) {
            navigator.serviceWorker.getRegistration = function() {
              return origGetRegistration.apply(this, arguments).then(function(reg) {
                if (reg && reg.showNotification) {
                  var origShow = reg.showNotification.bind(reg);
                  reg.showNotification = function(title, options) {
                    options = options || {};
                    window.postMessage({
                      type: '__messenger_notification__',
                      title: title || '',
                      body: options.body || '',
                      icon: options.icon || '',
                      tag: options.tag || ''
                    }, '*');
                    return origShow(title, options);
                  };
                }
                return reg;
              });
            };
          }
        }

        console.log('[Messenger-Linux] Notification interceptor injected');
      })();
    `

        win.webContents.executeJavaScript(script).catch((err) => {
            console.error('[Messenger-Linux] Failed to inject notification interceptor:', err)
        })
    }

    function createTray() {
        tray = new Tray(path.join(__dirname, 'icon.png'))
        tray.setToolTip('Messenger')

        const contextMenu = Menu.buildFromTemplate([
            {
                label: 'Open',
                click: () => {
                    showAndFocusWindow()
                }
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

        // Click trái → mở app
        tray.on('click', () => {
            showAndFocusWindow()
        })
    }

    app.whenReady().then(() => {
        app.userAgentFallback = CHROME_UA

        // Auto-grant notification permission cho Messenger
        session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
            callback(true)
        })

        session.fromPartition('persist:messenger').setPermissionRequestHandler((webContents, permission, callback) => {
            callback(true)
        })

        createWindow()
        createTray()
    })

    app.on('window-all-closed', (e) => {
        e.preventDefault()
    })
}

/* ---------------- Helpers ---------------- */

function showAndFocusWindow() {
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    // Trick force-focus trên Linux
    win.setAlwaysOnTop(true)
    win.focus()
    win.setAlwaysOnTop(false)
}

/* ---------------- IPC ---------------- */

ipcMain.on('notify', (event, data) => {
    const notifOptions = {
        title: data.title || 'Messenger',
        body: data.body || '',
        icon: path.join(__dirname, 'icon.png'),
        urgency: 'normal',
        actions: [{ type: 'button', text: 'Mở Messenger' }]
    }

    const notif = new Notification(notifOptions)

    notif.on('click', () => {
        console.log('[Messenger-Linux] Notification clicked')
        showAndFocusWindow()
    })

    notif.on('action', () => {
        console.log('[Messenger-Linux] Notification action triggered')
        showAndFocusWindow()
    })

    notif.show()
    console.log('[Messenger-Linux] Notification shown:', data.title, '-', data.body)
})

ipcMain.on('badge', (event, count) => {
    if (tray && !tray.isDestroyed()) {
        tray.setToolTip(
            count > 0 ? `Messenger (${count})` : 'Messenger'
        )
    }
})
