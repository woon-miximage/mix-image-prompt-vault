import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage'
import { db, storage } from './firebase'

const COLLECTION = 'prompts'
const FOLDERS_COLLECTION = 'prompt_folders'
const SAVINGS_COLLECTION = 'savings_transactions'
const LOCAL_KEY = 'mix-image-prompt-vault.local.v1'
const LOCAL_FOLDERS_KEY = 'mix-image-prompt-vault.folders.v1'
const LOCAL_SAVINGS_KEY = 'mix-image-prompt-vault.savings.v1'

const asDateValue = (value) => {
  if (!value) return new Date().toISOString()
  if (typeof value?.toDate === 'function') return value.toDate().toISOString()
  if (value instanceof Date) return value.toISOString()
  return value
}

export const normalizePrompt = (id, data = {}) => ({
  id,
  title: data.title || 'พรอมต์ไม่มีชื่อ',
  promptText: data.promptText || data.prompt || '',
  negativePrompt: data.negativePrompt || data.negative_prompt || '',
  category: data.category || data.page || 'main',
  folder: (data.folder || '').trim(),
  sortOrder:
    typeof data.sort_order === 'number'
      ? data.sort_order
      : typeof data.sortOrder === 'number'
      ? data.sortOrder
      : null,
  tags: Array.isArray(data.tags) ? data.tags : [],
  notes: data.notes || '',
  tool: data.tool || '',
  imageUrls: Array.isArray(data.image_urls)
    ? data.image_urls.filter(Boolean).slice(0, 4)
    : [data.image_url || data.image].filter(Boolean).slice(0, 4),
  imagePath: data.image_path || data.imagePath || '',
  favorite: Boolean(data.favorite ?? data.pinned),
  createdAt: asDateValue(data.created_at || data.createdAt),
  updatedAt: asDateValue(data.updated_at || data.updatedAt || data.created_at),
})

export const sortPrompts = (items = []) =>
  [...items].sort((a, b) => {
    const aHasOrder = typeof a.sortOrder === 'number' && !Number.isNaN(a.sortOrder)
    const bHasOrder = typeof b.sortOrder === 'number' && !Number.isNaN(b.sortOrder)
    if (aHasOrder && bHasOrder && a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder
    }
    if (aHasOrder && !bHasOrder) return -1
    if (!aHasOrder && bHasOrder) return 1
    return new Date(b.updatedAt) - new Date(a.updatedAt)
  })

export const readLocalPrompts = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]')
    return Array.isArray(parsed)
      ? sortPrompts(parsed.map((item) => normalizePrompt(item.id, item)))
      : []
  } catch {
    return []
  }
}

export const writeLocalPrompts = (items) => {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(items))
  } catch {
    // Ignore localStorage quota errors when cloud is primary
  }
}

export const readLocalFolders = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_FOLDERS_KEY) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export const writeLocalFolders = (folders) => {
  try {
    localStorage.setItem(LOCAL_FOLDERS_KEY, JSON.stringify(folders))
  } catch {
    // Ignore storage errors
  }
}

export const loadCloudFolders = async () => {
  try {
    const fetchOp = getDocs(collection(db, FOLDERS_COLLECTION)).then((snapshot) =>
      snapshot.docs
        .map((item) => {
          const d = item.data()
          return {
            id: item.id,
            name: (d.name || '').trim(),
            category: d.category || 'all',
            createdAt: asDateValue(d.created_at || d.createdAt),
          }
        })
        .filter((f) => f.name)
    )
    const timeoutOp = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Cloud folders timeout')), 4500)
    )
    return await Promise.race([fetchOp, timeoutOp])
  } catch {
    return readLocalFolders()
  }
}

export const saveCloudFolder = async ({ name, category = 'all' }) => {
  const cleanName = (name || '').trim()
  const nowIso = new Date().toISOString()
  try {
    const addOp = addDoc(collection(db, FOLDERS_COLLECTION), {
      name: cleanName,
      category,
      created_at: serverTimestamp(),
    }).then((created) => ({
      id: created.id,
      name: cleanName,
      category,
      createdAt: nowIso,
    }))
    const timeoutOp = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Save cloud folder timeout')), 4000)
    )
    return await Promise.race([addOp, timeoutOp])
  } catch {
    return { id: `folder-${Date.now()}`, name: cleanName, category, createdAt: nowIso }
  }
}

export const deleteCloudFolder = async (folderId) => {
  if (
    !folderId ||
    String(folderId).startsWith('folder-') ||
    String(folderId).startsWith('derived-')
  ) {
    return
  }
  try {
    await deleteDoc(doc(db, FOLDERS_COLLECTION, folderId))
  } catch {
    // Ignore if offline or local folder
  }
}

export const fileToLocalPreview = (file, maxSide = 760) => new Promise((resolve, reject) => {
  if (!file || !file.type?.startsWith('image/')) {
    reject(new Error('ไฟล์นี้ไม่ใช่ภาพที่รองรับ'))
    return
  }
  const objectUrl = URL.createObjectURL(file)
  const image = new Image()
  image.onerror = () => {
    URL.revokeObjectURL(objectUrl)
    reject(new Error('ไฟล์นี้ไม่ใช่ภาพที่รองรับ'))
  }
  image.onload = () => {
    try {
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/jpeg', 0.78))
    } finally {
      URL.revokeObjectURL(objectUrl)
    }
  }
  image.src = objectUrl
})

export const loadCloudPrompts = async () => {
  const snapshot = await getDocs(collection(db, COLLECTION))
  return sortPrompts(
    snapshot.docs.map((item) => normalizePrompt(item.id, item.data()))
  )
}

export const compressImageFile = (file, maxSide = 960, quality = 0.8) => new Promise((resolve, reject) => {
  if (!file || !file.type?.startsWith('image/')) {
    resolve(file)
    return
  }
  const objectUrl = URL.createObjectURL(file)
  const image = new Image()
  image.onerror = () => {
    URL.revokeObjectURL(objectUrl)
    reject(new Error('ไฟล์นี้ไม่ใช่ภาพที่รองรับ'))
  }
  image.onload = () => {
    const maxDim = Math.max(image.naturalWidth, image.naturalHeight)
    const scale = maxDim > maxSide ? maxSide / maxDim : 1
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    URL.revokeObjectURL(objectUrl)
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          resolve(file)
          return
        }
        const compressed = new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), {
          type: 'image/jpeg',
          lastModified: Date.now(),
        })
        resolve(compressed)
      },
      'image/jpeg',
      quality
    )
  }
  image.src = objectUrl
})

const safeFileName = (name = 'image') => name.replace(/[^a-z0-9._-]+/gi, '-').slice(0, 80)

// จดจำสถานะว่า Firebase Storage เปิดใช้งานอยู่หรือไม่ เพื่อไม่ให้เสียเวลารอ Timeout ซ้ำทุกครั้งที่กดบันทึก
let storageBucketReady = false

const uploadPromptImage = async (file, precompressedPreview = '') => {
  // ใช้ภาพที่บีบอัดไว้แล้วทันที หรือบีบอัดใหม่ความเร็วสูง (~25-45KB)
  const localPreview = precompressedPreview || (await fileToLocalPreview(file, 760).catch(() => ''))

  if (!storageBucketReady) {
    return { url: localPreview, path: '' }
  }

  try {
    const optimized = await compressImageFile(file, 960, 0.8).catch(() => file)
    const path = `prompt-images/${Date.now()}-${crypto.randomUUID()}-${safeFileName(file.name)}`
    const storageRef = ref(storage, path)

    const uploadPromise = uploadBytes(storageRef, optimized, { contentType: 'image/jpeg' })
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Firebase Storage timeout')), 2000)
    )

    await Promise.race([uploadPromise, timeoutPromise])
    const url = await getDownloadURL(storageRef)
    return { url, path }
  } catch (err) {
    storageBucketReady = false
    console.warn('ใช้ภาพ Preview แบบบีบอัดความเร็วสูง:', err?.message)
    return { url: localPreview, path: '' }
  }
}

export const saveCloudPrompt = async ({ id, data, imageFile, precompressedPreview = '' }) => {
  let image = null
  if (imageFile) {
    image = await uploadPromptImage(imageFile, precompressedPreview)
  }

  const now = serverTimestamp()
  const payload = {
    title: data.title.trim(),
    prompt: data.promptText.trim(),
    negative_prompt: data.negativePrompt.trim(),
    category: data.category,
    page: data.category,
    folder: (data.folder || '').trim(),
    tags: data.tags,
    notes: data.notes.trim(),
    tool: data.tool.trim(),
    favorite: Boolean(data.favorite),
    updated_at: now,
  }

  if (typeof data.sortOrder === 'number') {
    payload.sort_order = data.sortOrder
  }

  if (image?.url) {
    payload.image_url = image.url
    payload.image_urls = [image.url]
    payload.image_path = image.path || ''
  } else if (data.imageUrls?.length) {
    payload.image_url = data.imageUrls[0]
    payload.image_urls = data.imageUrls
    payload.image_path = data.imagePath || ''
  } else {
    payload.image_url = ''
    payload.image_urls = []
    payload.image_path = ''
  }

  const firestoreOp = id
    ? updateDoc(doc(db, COLLECTION, id), payload).then(() =>
        normalizePrompt(id, { ...data, ...payload, updated_at: new Date().toISOString() })
      )
    : addDoc(collection(db, COLLECTION), { ...payload, created_at: now }).then((created) =>
        normalizePrompt(created.id, { ...data, ...payload, created_at: new Date().toISOString() })
      )

  const timeoutOp = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('Firestore timeout')), 6000)
  )

  return await Promise.race([firestoreOp, timeoutOp])
}

export const updateCloudPrompt = async (item) => {
  if (!item?.id || String(item.id).startsWith('local-')) return
  const payload = {
    favorite: Boolean(item.favorite),
    folder: (item.folder || '').trim(),
    updated_at: serverTimestamp(),
  }
  if (item.category) {
    payload.category = item.category
    payload.page = item.category
  }
  if (typeof item.sortOrder === 'number') {
    payload.sort_order = item.sortOrder
  }
  await updateDoc(doc(db, COLLECTION, item.id), payload)
}

export const updateCloudPromptsOrder = async (itemsToUpdate = []) => {
  await Promise.allSettled(
    itemsToUpdate
      .filter((item) => item?.id && !String(item.id).startsWith('local-'))
      .map((item) =>
        updateDoc(doc(db, COLLECTION, item.id), {
          sort_order: item.sortOrder,
          folder: (item.folder || '').trim(),
        })
      )
  )
}

export const deleteCloudPrompt = async (item) => {
  if (!item?.id || String(item.id).startsWith('local-')) return
  try {
    await deleteDoc(doc(db, COLLECTION, item.id))
  } catch (err) {
    console.warn('deleteDoc error:', err)
  }
  if (item.imagePath) {
    try {
      await deleteObject(ref(storage, item.imagePath))
    } catch {
      // A missing image must not make the prompt record look undeletable.
    }
  }
}

// =====================================================================
// Savings / เงินออม — CRUD helpers
// =====================================================================

const normalizeTxn = (id, data = {}) => ({
  id,
  type: data.type || 'income', // 'income' | 'expense'
  amount: Number(data.amount) || 0,
  label: data.label || '',
  date: data.date || new Date().toISOString().slice(0, 10), // YYYY-MM-DD
  createdAt: asDateValue(data.created_at || data.createdAt),
})

export const readLocalSavings = () => {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_SAVINGS_KEY) || '[]')
  } catch {
    return []
  }
}

export const writeLocalSavings = (txns) => {
  try {
    localStorage.setItem(LOCAL_SAVINGS_KEY, JSON.stringify(txns))
  } catch {
    // storage full – ignore
  }
}

export const loadCloudSavings = async () => {
  const snap = await getDocs(collection(db, SAVINGS_COLLECTION))
  return snap.docs.map((d) => normalizeTxn(d.id, d.data()))
}

export const saveCloudSavingsTxn = async (txn) => {
  const docRef = await addDoc(collection(db, SAVINGS_COLLECTION), {
    type: txn.type,
    amount: txn.amount,
    label: txn.label,
    date: txn.date,
    created_at: serverTimestamp(),
  })
  return docRef.id
}

export const deleteCloudSavingsTxn = async (id) => {
  if (!id || String(id).startsWith('local-')) return
  try {
    await deleteDoc(doc(db, SAVINGS_COLLECTION, id))
  } catch (err) {
    console.warn('deleteDoc (savings) error:', err)
  }
}

// =====================================================================
// Savings Virtual Accounts & Cards — CRUD helpers
// =====================================================================

const SAVINGS_ACCOUNTS_COLLECTION = 'savings_accounts'
const LOCAL_ACCOUNTS_KEY = 'mix-image-prompt-vault.savings-accounts.v1'

const DEFAULT_ACCOUNTS = [
  {
    id: 'kbank-main',
    type: 'bank',
    bank: 'kbank',
    bankName: 'ธนาคารกสิกรไทย',
    bankCode: 'KBANK',
    accNumber: '199-8-81994-2',
    accName: 'NATTANONT VONGKASAI',
    label: 'บัญชีหลักรับเงิน',
    color: 'kbank',
    expiry: '12/29',
    cvv: '888',
    createdAt: new Date().toISOString(),
  }
]

export const readLocalAccounts = () => {
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNTS_KEY)
    if (!raw) return DEFAULT_ACCOUNTS
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_ACCOUNTS
  } catch {
    return DEFAULT_ACCOUNTS
  }
}

export const writeLocalAccounts = (accounts) => {
  try {
    localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(accounts))
  } catch {
    // ignore
  }
}

const normalizeAccount = (id, data = {}) => ({
  id,
  type: data.type || 'bank',
  bank: data.bank || 'kbank',
  bankName: data.bankName || 'ธนาคารกสิกรไทย',
  bankCode: data.bankCode || 'KBANK',
  accNumber: data.accNumber || data.account_number || '',
  accName: data.accName || data.account_name || '',
  label: data.label || '',
  color: data.color || 'kbank',
  expiry: data.expiry || data.exp || (id === 'kbank-main' ? '12/29' : ''),
  cvv: data.cvv || data.cvc || (id === 'kbank-main' ? '888' : ''),
  sortOrder:
    typeof data.sortOrder === 'number'
      ? data.sortOrder
      : typeof data.sort_order === 'number'
      ? data.sort_order
      : null,
  createdAt: asDateValue(data.created_at || data.createdAt),
})

export const loadCloudAccounts = async () => {
  const snap = await getDocs(collection(db, SAVINGS_ACCOUNTS_COLLECTION))
  if (snap.empty) {
    return DEFAULT_ACCOUNTS
  }
  const list = snap.docs.map((d) => normalizeAccount(d.id, d.data()))
  return list.sort((a, b) => {
    const aOrder = typeof a.sortOrder === 'number' ? a.sortOrder : Number.MAX_SAFE_INTEGER
    const bOrder = typeof b.sortOrder === 'number' ? b.sortOrder : Number.MAX_SAFE_INTEGER
    if (aOrder !== bOrder) return aOrder - bOrder
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  })
}

export const saveCloudAccount = async (acc) => {
  const docRef = await addDoc(collection(db, SAVINGS_ACCOUNTS_COLLECTION), {
    type: acc.type || 'bank',
    bank: acc.bank || 'kbank',
    bankName: acc.bankName || 'ธนาคารกสิกรไทย',
    bankCode: acc.bankCode || 'KBANK',
    accNumber: acc.accNumber || '',
    accName: acc.accName || '',
    label: acc.label || '',
    color: acc.color || 'kbank',
    expiry: acc.expiry || '',
    cvv: acc.cvv || '',
    sortOrder: typeof acc.sortOrder === 'number' ? acc.sortOrder : 0,
    created_at: serverTimestamp(),
  })
  return docRef.id
}

export const updateCloudAccount = async (acc) => {
  if (!acc?.id || String(acc.id).startsWith('local-')) return
  try {
    await updateDoc(doc(db, SAVINGS_ACCOUNTS_COLLECTION, acc.id), {
      type: acc.type || 'bank',
      bank: acc.bank || 'kbank',
      bankName: acc.bankName || 'ธนาคารกสิกรไทย',
      bankCode: acc.bankCode || 'KBANK',
      accNumber: acc.accNumber || '',
      accName: acc.accName || '',
      label: acc.label || '',
      color: acc.color || 'kbank',
      expiry: acc.expiry || '',
      cvv: acc.cvv || '',
      ...(typeof acc.sortOrder === 'number' ? { sortOrder: acc.sortOrder } : {}),
      updated_at: serverTimestamp(),
    })
  } catch (err) {
    console.warn('updateDoc (account) error:', err)
  }
}

export const updateCloudAccountOrder = async (accounts = []) => {
  try {
    await Promise.all(
      accounts.map((acc, idx) => {
        if (!acc?.id || String(acc.id).startsWith('local-') || acc.id === 'kbank-main') {
          return Promise.resolve()
        }
        return updateDoc(doc(db, SAVINGS_ACCOUNTS_COLLECTION, acc.id), {
          sortOrder: idx,
          updated_at: serverTimestamp(),
        }).catch(() => {})
      })
    )
  } catch (err) {
    console.warn('updateCloudAccountOrder error:', err)
  }
}

export const deleteCloudAccount = async (id) => {
  if (!id || String(id).startsWith('local-')) return
  try {
    await deleteDoc(doc(db, SAVINGS_ACCOUNTS_COLLECTION, id))
  } catch (err) {
    console.warn('deleteDoc (account) error:', err)
  }
}

// =====================================================================
// Persona & Knowledge Base Modules — Firestore & Local Mirror CRUD
// =====================================================================

const PERSONA_COLLECTION = 'persona_modules'
const LOCAL_PERSONA_KEY = 'mix-image-prompt-vault.persona-db.v1'

const normalizePersonaModule = (id, data = {}) => ({
  id,
  order: typeof data.order === 'number' ? data.order : 99,
  key: data.key || id,
  title: data.title || id,
  badge: data.badge || '',
  description: data.description || '',
  activation: data.activation || 'always',
  enabled: typeof data.enabled === 'boolean' ? data.enabled : true,
  manualFile: data.manualFile || '',
  manualUrl: data.manualUrl || '',
  fullSizeBytes: Number(data.fullSizeBytes) || 0,
  isMasterManual: Boolean(data.isMasterManual),
  content: data.content || '',
  updatedAt: asDateValue(data.updated_at || data.updatedAt || data.created_at),
})

export const readLocalPersonaModules = (fallbackModules = []) => {
  try {
    const raw = localStorage.getItem(LOCAL_PERSONA_KEY)
    if (!raw) return fallbackModules
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return fallbackModules
    const map = new Map(parsed.map((m) => [m.id, normalizePersonaModule(m.id, m)]))
    for (const def of fallbackModules) {
      if (!map.has(def.id)) map.set(def.id, normalizePersonaModule(def.id, def))
    }
    return Array.from(map.values()).sort((a, b) => a.order - b.order)
  } catch {
    return fallbackModules
  }
}

export const writeLocalPersonaModules = (modules) => {
  try {
    localStorage.setItem(LOCAL_PERSONA_KEY, JSON.stringify(modules))
  } catch {
    // ignore storage quota errors
  }
}

export const saveCloudPersonaModule = async (mod) => {
  if (!mod?.id) return
  await setDoc(
    doc(db, PERSONA_COLLECTION, mod.id),
    {
      order: typeof mod.order === 'number' ? mod.order : 99,
      key: mod.key || mod.id,
      title: mod.title || '',
      badge: mod.badge || '',
      description: mod.description || '',
      activation: mod.activation || 'always',
      enabled: typeof mod.enabled === 'boolean' ? mod.enabled : true,
      manualFile: mod.manualFile || '',
      manualUrl: mod.manualUrl || '',
      fullSizeBytes: Number(mod.fullSizeBytes) || 0,
      isMasterManual: Boolean(mod.isMasterManual),
      content: mod.content || '',
      updated_at: serverTimestamp(),
    },
    { merge: true }
  )
}

export const loadCloudPersonaModules = async (defaultModules = []) => {
  const snap = await getDocs(collection(db, PERSONA_COLLECTION))
  const existingMap = new Map()
  snap.docs.forEach((d) => {
    existingMap.set(d.id, normalizePersonaModule(d.id, d.data()))
  })

  // Seed any missing default modules into Firestore idempotently
  const missing = defaultModules.filter((def) => !existingMap.has(def.id))
  if (missing.length > 0) {
    await Promise.all(
      missing.map((def) =>
        setDoc(
          doc(db, PERSONA_COLLECTION, def.id),
          {
            ...def,
            created_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          },
          { merge: true }
        )
      )
    )
    missing.forEach((def) => {
      existingMap.set(def.id, normalizePersonaModule(def.id, def))
    })
  }

  return Array.from(existingMap.values()).sort((a, b) => a.order - b.order)
}

// =====================================================================
// JongJang AI Chat Archive & Rolling Memory — Firestore & Local Mirror
// =====================================================================

const CHATS_COLLECTION = 'jongjang_chats'
const LOCAL_CHAT_SESSIONS_KEY = 'mix-image-prompt-vault.chat-sessions.v1'
const LOCAL_CHAT_MSGS_PREFIX = 'mix-image-prompt-vault.chat-msgs.'

export const shrinkDataUrlForArchive = (dataUrl, maxSide = 360) =>
  new Promise((resolve) => {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      resolve(dataUrl || '')
      return
    }
    const img = new Image()
    img.onload = () => {
      try {
        const maxDim = Math.max(img.naturalWidth || 1, img.naturalHeight || 1)
        const scale = Math.min(1, maxSide / maxDim)
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.68))
      } catch {
        resolve('')
      }
    }
    img.onerror = () => resolve('')
    img.src = dataUrl
  })

export const buildRollingSessionSummary = (messages = [], windowSize = 4) => {
  const valid = (Array.isArray(messages) ? messages : []).filter((m) => !m?.isError)
  if (valid.length <= windowSize) return ''

  const older = valid.slice(0, Math.max(0, valid.length - windowSize))
  const userTopics = older
    .filter((m) => m.role === 'user' && m.text)
    .slice(-4)
    .map((m) => String(m.text).replace(/\s+/g, ' ').trim().slice(0, 90))

  const latestExtracted = [...older]
    .reverse()
    .find((m) => m.role === 'assistant' && m.extractedPrompt)?.extractedPrompt

  const parts = []
  if (userTopics.length > 0) {
    parts.push(`หัวข้อ/คำสั่งก่อนหน้า: ${userTopics.join(' → ')}`)
  }
  if (latestExtracted) {
    parts.push(
      `พรอมต์ล่าสุดก่อนหน้า: "${latestExtracted.title || '-'}" (${latestExtracted.category || 'main'} | ${latestExtracted.tool || 'AI'}) -> ${String(latestExtracted.promptText || '').replace(/\s+/g, ' ').slice(0, 220)}`
    )
  } else {
    const lastAssistant = [...older].reverse().find((m) => m.role === 'assistant' && m.text)
    if (lastAssistant) {
      parts.push(`ข้อสรุปล่าสุดก่อนหน้า: ${String(lastAssistant.text).replace(/\s+/g, ' ').slice(0, 180)}`)
    }
  }
  return parts.join('\n').slice(0, 850)
}

const normalizeChatSession = (id, data = {}) => ({
  id,
  title: data.title || 'แชทใหม่กับจ๋องแจ๋ง',
  preview: data.preview || '',
  rollingSummary: data.rollingSummary || '',
  messageCount: Number(data.messageCount) || 0,
  totalTokens: Number(data.totalTokens) || 0,
  lastEmotion: data.lastEmotion || 'greeting',
  createdAt: asDateValue(data.created_at || data.createdAt),
  updatedAt: asDateValue(data.updated_at || data.updatedAt || data.created_at),
})

const normalizeChatMessage = (id, data = {}) => ({
  id,
  role: data.role === 'user' ? 'user' : 'assistant',
  text: data.text || '',
  emotion: data.emotion || '',
  reasoning: data.reasoning || '',
  extractedPrompt: data.extractedPrompt || null,
  sunoMeta: data.sunoMeta || null,
  promptTier: data.promptTier || '',
  modelId: data.modelId || '',
  usage: data.usage || null,
  latencyMs: data.latencyMs || null,
  images: Array.isArray(data.images) ? data.images : [],
  createdAt: asDateValue(data.created_at || data.createdAt),
})

export const readLocalChatSessions = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_CHAT_SESSIONS_KEY) || '[]')
    return Array.isArray(parsed)
      ? parsed.map((s) => normalizeChatSession(s.id, s)).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      : []
  } catch {
    return []
  }
}

export const writeLocalChatSessions = (sessions = []) => {
  try {
    localStorage.setItem(LOCAL_CHAT_SESSIONS_KEY, JSON.stringify(sessions.slice(0, 30)))
  } catch {
    // ignore storage quota
  }
}

export const readLocalChatMessages = (sessionId) => {
  if (!sessionId) return []
  try {
    const parsed = JSON.parse(localStorage.getItem(`${LOCAL_CHAT_MSGS_PREFIX}${sessionId}`) || '[]')
    return Array.isArray(parsed)
      ? parsed.map((m) => normalizeChatMessage(m.id, m)).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
      : []
  } catch {
    return []
  }
}

export const writeLocalChatMessages = (sessionId, messages = []) => {
  if (!sessionId) return
  try {
    const trimmed = messages.slice(-40).map((m, idx, arr) => ({
      ...m,
      // Keep full image preview only on latest 4 messages in localStorage cache
      images:
        Array.isArray(m.images) && m.images.length
          ? m.images.map((im) => ({
              format: im.format || 'jpeg',
              thumbUrl: im.thumbUrl || im.vaultThumb || (idx >= arr.length - 4 ? im.dataUrl : ''),
              vaultThumb: im.vaultThumb || im.thumbUrl || '',
              ...(idx >= arr.length - 4 && im.dataUrl ? { dataUrl: im.dataUrl } : {}),
            }))
          : [],
    }))
    localStorage.setItem(`${LOCAL_CHAT_MSGS_PREFIX}${sessionId}`, JSON.stringify(trimmed))
  } catch {
    // ignore quota error
  }
}

export const loadCloudChatSessions = async () => {
  const fetchOp = getDocs(collection(db, CHATS_COLLECTION)).then((snap) =>
    snap.docs
      .map((d) => normalizeChatSession(d.id, d.data()))
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      .slice(0, 40)
  )
  const timeoutOp = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('Cloud chat sessions timeout')), 5000)
  )
  return await Promise.race([fetchOp, timeoutOp])
}

export const loadCloudChatMessages = async (sessionId) => {
  if (!sessionId) return []
  const fetchOp = getDocs(collection(db, CHATS_COLLECTION, sessionId, 'messages')).then((snap) =>
    snap.docs
      .map((d) => normalizeChatMessage(d.id, d.data()))
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
  )
  const timeoutOp = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('Cloud chat messages timeout')), 5000)
  )
  return await Promise.race([fetchOp, timeoutOp])
}

export const saveCloudChatTurn = async ({ session, newMessages = [], allMessages = [] }) => {
  if (!session?.id) return
  const validAll = allMessages.filter((m) => !m?.isError)
  const firstUser = validAll.find((m) => m.role === 'user' && m.text)
  const lastMsg = validAll[validAll.length - 1]
  const totalTokens = validAll.reduce((acc, m) => acc + (Number(m?.usage?.totalTokens) || 0), 0)
  const derivedTitle =
    session.title && session.title !== 'แชทใหม่กับจ๋องแจ๋ง'
      ? session.title
      : firstUser?.text
      ? String(firstUser.text).replace(/\s+/g, ' ').trim().slice(0, 56)
      : 'แชทกับจ๋องแจ๋ง'

  const rollingSummary = buildRollingSessionSummary(validAll, 4)
  const preview = lastMsg?.text
    ? String(lastMsg.text).replace(/\s+/g, ' ').trim().slice(0, 110)
    : session.preview || ''

  // Persist compact message docs into subcollection first
  for (const msg of newMessages) {
    if (!msg?.id || msg.isError) continue
    const archiveImages = []
    if (Array.isArray(msg.images)) {
      for (const im of msg.images.slice(0, 3)) {
        const thumbUrl =
          im.thumbUrl || (await shrinkDataUrlForArchive(im.vaultThumb || im.dataUrl, 360))
        if (thumbUrl) {
          archiveImages.push({ format: im.format || 'jpeg', thumbUrl })
        }
      }
    }

    await setDoc(
      doc(db, CHATS_COLLECTION, session.id, 'messages', msg.id),
      {
        role: msg.role,
        text: String(msg.text || '').slice(0, 40000),
        emotion: msg.emotion || '',
        reasoning: String(msg.reasoning || '').slice(0, 20000),
        extractedPrompt: msg.extractedPrompt || null,
        sunoMeta: msg.sunoMeta || null,
        promptTier: msg.promptTier || '',
        modelId: msg.modelId || '',
        usage: msg.usage || null,
        latencyMs: msg.latencyMs || null,
        images: archiveImages,
        createdAt: msg.createdAt || new Date().toISOString(),
        created_at: serverTimestamp(),
      },
      { merge: true }
    )
  }

  // Update session header doc
  await setDoc(
    doc(db, CHATS_COLLECTION, session.id),
    {
      title: derivedTitle,
      preview,
      rollingSummary,
      messageCount: validAll.length,
      totalTokens,
      lastEmotion: [...validAll].reverse().find((m) => m.emotion)?.emotion || 'greeting',
      createdAt: session.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      updated_at: serverTimestamp(),
    },
    { merge: true }
  )

  return {
    ...session,
    title: derivedTitle,
    preview,
    rollingSummary,
    messageCount: validAll.length,
    totalTokens,
    updatedAt: new Date().toISOString(),
  }
}

export const deleteCloudChatSession = async (sessionId) => {
  if (!sessionId) return
  try {
    localStorage.removeItem(`${LOCAL_CHAT_MSGS_PREFIX}${sessionId}`)
    const rest = readLocalChatSessions().filter((s) => s.id !== sessionId)
    writeLocalChatSessions(rest)
  } catch {
    // ignore
  }
  try {
    const msgsSnap = await getDocs(collection(db, CHATS_COLLECTION, sessionId, 'messages'))
    const batch = writeBatch(db)
    msgsSnap.docs.forEach((d) => batch.delete(d.ref))
    batch.delete(doc(db, CHATS_COLLECTION, sessionId))
    await batch.commit()
  } catch (err) {
    console.warn('deleteCloudChatSession error:', err)
  }
}
