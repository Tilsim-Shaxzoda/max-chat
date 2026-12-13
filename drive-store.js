const fs = require('fs');
const { GoogleAuth } = require('google-auth-library');

const credentials = process.env.GOOGLE_SERVICE_ACCOUNT_KEY
    ? JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY)
    : null;
const auth = credentials
    ? new GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/drive'] })
    : null;

async function downloadFile(fileId) {
    const res = await auth.request({
        url: `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
        responseType: 'text'
    });
    return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
}

async function uploadFile(fileId, content) {
    await auth.request({
        url: `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`,
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        data: content
    });
}

function parseOrDefault(text, defaultValue) {
    try {
        const value = JSON.parse(text);
        if (Array.isArray(value) === Array.isArray(defaultValue) && typeof value === 'object' && value) return value;
    } catch (e) {}
    return defaultValue;
}

// Ma'lumot xotirada turadi; har o'zgarishda lokal faylga va (bir oz kechiktirib) Drive'ga yoziladi.
function createStore(localPath, driveFileId, defaultValue) {
    const useDrive = Boolean(auth && driveFileId);
    let cache = defaultValue;
    let timer = null;
    let queue = Promise.resolve();

    async function load() {
        if (useDrive) {
            // Drive'dan o'qib bo'lmasa server ishga tushmaydi — aks holda bo'sh ma'lumot Drive'dagini ustidan yozib yuboradi.
            let lastError;
            for (let attempt = 1; attempt <= 5; attempt++) {
                try {
                    cache = parseOrDefault(await downloadFile(driveFileId), defaultValue);
                    console.log(`Drive'dan yuklandi: ${localPath}`);
                    return;
                } catch (e) {
                    lastError = e;
                    console.error(`Drive o'qish xatosi (${attempt}/5):`, e.message);
                    await new Promise(r => setTimeout(r, 2000 * attempt));
                }
            }
            throw lastError;
        }
        try { cache = parseOrDefault(fs.readFileSync(localPath, 'utf8'), defaultValue); } catch (e) { cache = defaultValue; }
    }

    function flush() {
        if (!useDrive) return queue;
        clearTimeout(timer);
        timer = null;
        const body = JSON.stringify(cache);
        queue = queue
            .then(() => uploadFile(driveFileId, body))
            .catch(e => console.error(`Drive yozish xatosi (${localPath}):`, e.message));
        return queue;
    }

    function get() { return cache; }

    function set(value) {
        cache = value;
        try { fs.writeFileSync(localPath, JSON.stringify(value)); } catch (e) {}
        if (useDrive) {
            clearTimeout(timer);
            timer = setTimeout(flush, 1500);
        }
    }

    return { load, get, set, flush, useDrive };
}

module.exports = { createStore };
