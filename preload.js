const { ipcRenderer } = require('electron')

window.addEventListener('DOMContentLoaded', () => {

    const OriginalNotification = window.Notification

    window.Notification = new Proxy(OriginalNotification, {
        construct(target, args) {
            ipcRenderer.send('notify', {
                title: args[0],
                body: args[1]?.body || ''
            })
            return {}
        }
    })

    setInterval(() => {
        const match = document.title.match(/\((\d+)\)/)
        const count = match ? parseInt(match[1]) : 0
        ipcRenderer.send('badge', count)
    }, 3000)

})
