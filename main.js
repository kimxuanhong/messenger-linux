const { app, BrowserWindow, Tray, ipcMain, Notification, Menu } = require('electron')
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

        // Hide khi bấm nút X (không thoát)
        win.on('close', (e) => {
            if (!app.isQuiting) {
                e.preventDefault()
                win.hide()
            }
        })
    }

    function createTray() {
        tray = new Tray(path.join(__dirname, 'icon.png'))
        tray.setToolTip('Messenger')

        const contextMenu = Menu.buildFromTemplate([
            {
                label: 'Open',
                click: () => {
                    if (win) {
                        win.show()
                        win.focus()
                    }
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
            if (win) {
                win.show()
                win.focus()
            }
        })
    }

    app.whenReady().then(() => {
        app.userAgentFallback = CHROME_UA
        createWindow()
        createTray()
    })

    app.on('window-all-closed', (e) => {
        e.preventDefault()
    })
}

/* ---------------- IPC ---------------- */

ipcMain.on('notify', (event, data) => {
    const notif = new Notification({
        title: data.title,
        body: data.body
    })

    notif.on('click', () => {
        if (win) {
            win.show()
            win.focus()
        }
    })

    notif.show()
})

ipcMain.on('badge', (event, count) => {
    if (tray && !tray.isDestroyed()) {
        tray.setToolTip(
            count > 0 ? `Messenger (${count})` : 'Messenger'
        )
    }
})
