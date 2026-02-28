const { ipcRenderer } = require('electron')

window.addEventListener('DOMContentLoaded', () => {

    // ===== NOTIFICATION BRIDGE =====
    // Lắng nghe postMessage từ page context (injected script)
    // và chuyển tiếp tới main process qua IPC
    window.addEventListener('message', (event) => {
        if (event.data && event.data.type === '__messenger_notification__') {
            ipcRenderer.send('notify', {
                title: event.data.title || 'Messenger',
                body: event.data.body || '',
                icon: event.data.icon || '',
                tag: event.data.tag || ''
            })
        }
    })

    // ===== BADGE COUNT =====
    // Theo dõi số tin nhắn chưa đọc từ title
    setInterval(() => {
        const match = document.title.match(/\((\d+)\)/)
        const count = match ? parseInt(match[1]) : 0
        ipcRenderer.send('badge', count)
    }, 3000)

    // ===== MUTATION OBSERVER FALLBACK =====
    // Nếu Messenger dùng custom notification element trong DOM
    const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            for (const node of mutation.addedNodes) {
                if (node.nodeType === Node.ELEMENT_NODE) {
                    const notifEl = node.querySelector && (
                        node.querySelector('[class*="notification"]') ||
                        node.querySelector('[class*="toast"]') ||
                        node.querySelector('[class*="noti"]')
                    )
                    if (notifEl) {
                        const text = notifEl.textContent || ''
                        if (text.trim().length > 0) {
                            ipcRenderer.send('notify', {
                                title: 'Messenger',
                                body: text.trim().substring(0, 200)
                            })
                        }
                    }
                }
            }
        }
    })

    // Bắt đầu observe sau khi DOM sẵn sàng
    setTimeout(() => {
        observer.observe(document.body, {
            childList: true,
            subtree: true
        })
    }, 5000)

})
