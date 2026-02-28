const { ipcRenderer } = require('electron')

window.addEventListener('DOMContentLoaded', () => {

    // ===== BADGE COUNT =====
    setInterval(() => {
        const match = document.title.match(/\((\d+)\)/)
        const count = match ? parseInt(match[1]) : 0
        ipcRenderer.send('badge', count)
    }, 3000)

})
