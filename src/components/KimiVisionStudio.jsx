import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_PERSONA_MODULES,
  HAS_CUSTOM_EMOTION_SPRITES,
  JONGJANG_EMOTIONS,
} from '../data/defaultPersonaDb'
import {
  buildRollingSessionSummary,
  deleteCloudChatSession,
  fileToLocalPreview,
  loadCloudChatMessages,
  loadCloudChatSessions,
  loadCloudPersonaModules,
  readLocalChatMessages,
  readLocalChatSessions,
  readLocalPersonaModules,
  saveCloudChatTurn,
  saveCloudPersonaModule,
  writeLocalChatMessages,
  writeLocalChatSessions,
  writeLocalPersonaModules,
} from '../lib/repository'

const DEFAULT_KIMI_ENDPOINT = 'https://sld2fhpm6ejz4jhz4xfsvjdb3y0xszyn.lambda-url.ap-southeast-2.on.aws/'
const STORAGE_ENDPOINT_KEY = 'mix_kimi_endpoint_v1'
const STORAGE_PASSCODE_KEY = 'mix_kimi_passcode_v1'
const STORAGE_MODEL_KEY = 'mix_kimi_model_v1'
const STORAGE_PERSONA_KEY = 'mix_kimi_persona_v1'
const STORAGE_CHAT_KEY = 'mix_kimi_chat_history_v1'
const STORAGE_ACTIVE_SESSION_KEY = 'mix_jongjang_active_session_v1'

const createSessionId = () => `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

const KIMI_MODELS = [
  { id: 'global.moonshotai.kimi-k3.1', label: 'จ๋องแจ๋ง • Kimi K3.1 (Vision + Reasoning)' },
  { id: 'global.moonshotai.kimi-k3', label: 'จ๋องแจ๋ง • Kimi K3 (1M Context)' },
]

const QUICK_PROMPTS = [
  {
    id: 'extract',
    label: '✨ แกะภาพ → พรอมต์',
    mode: 'analyze_image',
    text: 'วิเคราะห์ภาพนี้แบบละเอียดแล้วแตกเป็น Positive Prompt, Negative Prompt, หมวดหมู่, โมเดลที่แนะนำ และ Tags พร้อมสรุปเทคนิคการจัดแสง/มุมกล้องให้ด้วย',
  },
  {
    id: 'portrait-id',
    label: '🪪 ล็อคหน้า / แต่งชุด',
    mode: 'analyze_image',
    text: 'ช่วยแกะสไตล์เสื้อผ้า แสงสตูดิโอ ฉากหลัง และองค์ประกอบจากภาพนี้เพื่อทำเป็นพรอมต์เปลี่ยนชุดหรือรีทัชภาพบุคคล โดยรักษาเอกลักษณ์ใบหน้า โครงหน้า และสัดส่วนเดิมอย่างเคร่งครัด',
  },
  {
    id: 'suno-song',
    label: '🎵 แต่งเพลง Suno v6',
    mode: 'suno',
    text: 'ช่วยออกแบบเพลง Suno v6 ตามกฎ 7-Layer, Variety = Off และ R-01–R-22 โดยวาง Intent Card สั้น ๆ แล้วสร้าง Style Prompt (ภาษาอังกฤษ), Exclude Styles (คำนามโดด), Sliders และเนื้อร้องไทย 2 ชุด (ฉบับเผยแพร่ + ฉบับสะกดตามเสียงให้ AI ร้องไม่เพี้ยน)',
  },
  {
    id: 'suno-fusion',
    label: '🔥 สูตร Fusion 4 ชั้น',
    mode: 'suno',
    text: 'ช่วยออกแบบสูตร Multi-Style Fusion 4 ชั้นเสียง (Rhythm Anchor + Lead Timbre + Harmony/Texture + Vocal/Mix) สำหรับ Suno v6 โดยระบุ BPM, คีย์/โหมด, Exclude Styles และโครงสร้างท่อนเพลงให้พร้อมกด Generate',
  },
  {
    id: 'refine-cine',
    label: '🎬 ปรับ Cinematic',
    mode: 'chat',
    text: 'ช่วยนำพรอมต์ล่าสุดที่เราคุยกันมาปรับโทนแสง สี และมุมกล้องให้ดูสมจริงแบบ Cinematic Editorial พร้อมอัปเดตพรอมต์ให้ใหม่ 1 ชุดที่ดีที่สุด',
  },
  {
    id: 'tech-note',
    label: '📝 สรุปลงโน้ต',
    mode: 'chat',
    text: 'ช่วยสรุปเทคนิคสำคัญ โครงสร้าง คำสั่ง และสิ่งที่ควรระวังจากงานนี้เป็นโน้ตภาษาไทยอ่านง่าย พร้อมจัดให้อยู่ในหมวด note',
  },
]

const EMOTION_MAP = new Map(JONGJANG_EMOTIONS.map((e) => [e.id, e]))

function getEmotionMeta(emotionId) {
  return EMOTION_MAP.get(emotionId) || EMOTION_MAP.get('idle')
}

function EmotionAvatar({ emotionId = 'idle', size = 36, className = '' }) {
  const meta = getEmotionMeta(emotionId)
  const fallbackSrc = `./icons/mascot/${meta.fallbackIcon}.png`
  const preferredSrc = HAS_CUSTOM_EMOTION_SPRITES
    ? `./icons/mascot/emotions/${meta.num}_${meta.id}.png`
    : fallbackSrc
  const [src, setSrc] = useState(preferredSrc)

  useEffect(() => {
    setSrc(
      HAS_CUSTOM_EMOTION_SPRITES
        ? `./icons/mascot/emotions/${meta.num}_${meta.id}.png`
        : `./icons/mascot/${meta.fallbackIcon}.png`
    )
  }, [meta.num, meta.id, meta.fallbackIcon])

  return (
    <img
      src={src}
      alt={`จ๋องแจ๋ง (${meta.label})`}
      width={size}
      height={size}
      loading="lazy"
      className={`jongjang-emotion-img ${className}`.trim()}
      onError={() => {
        if (src !== fallbackSrc) {
          setSrc(fallbackSrc)
        }
      }}
    />
  )
}

function renderFormattedText(text = '') {
  const parts = String(text || '').split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g)
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={i} className="jongjang-inline-code">
          {part.slice(1, -1)}
        </code>
      )
    }
    return part
  })
}

function readStorage(key, fallback = '') {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // ignore storage quota errors
  }
}

function readSavedChat() {
  try {
    const raw = localStorage.getItem(STORAGE_CHAT_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.slice(-24) : []
  } catch {
    return []
  }
}

function saveChatSafely(messages) {
  const sliced = messages.slice(-20)
  try {
    localStorage.setItem(STORAGE_CHAT_KEY, JSON.stringify(sliced))
  } catch {
    const compact = sliced.map((m, idx) =>
      idx < sliced.length - 4 && m.images?.length
        ? { ...m, images: m.images.map((im) => ({ format: im.format, stripped: true })) }
        : m
    )
    try {
      localStorage.setItem(STORAGE_CHAT_KEY, JSON.stringify(compact))
    } catch {
      // ignore
    }
  }
}

function dataUrlToPayloadImage(dataUrl, fallbackMime = 'image/jpeg') {
  if (!dataUrl || typeof dataUrl !== 'string') return null
  const match = dataUrl.match(/^data:image\/([a-z0-9.+-]+);base64,([\s\S]+)$/i)
  if (!match) return null
  const fmt = match[1].toLowerCase().includes('png')
    ? 'png'
    : match[1].toLowerCase().includes('webp')
    ? 'webp'
    : 'jpeg'
  return {
    format: fmt || (fallbackMime.includes('png') ? 'png' : 'jpeg'),
    base64: match[2],
    dataUrl,
  }
}

function formatBytes(bytes) {
  if (!bytes) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function detectMusicIntentClient(text = '') {
  return /suno|v6|เพลง|เนื้อเพลง|ทำนอง|บีต|คอร์ด|วรรณยุกต์|ร้อง|ดนตรี|หมอลำ|ลูกทุ่ง|แร็ป|ฮิปฮอป|fusion|bpm|lufs|lyrics|soul gate|สไตล์เพลง/i.test(
    text
  )
}

export const KimiVisionStudio = memo(function KimiVisionStudio({
  items = [],
  categories = [],
  onImportToEditor,
  onQuickSavePrompt,
  onCopyText,
  flash,
  ThreeDIcon,
  Icon,
}) {
  const [endpointUrl, setEndpointUrl] = useState(
    () => readStorage(STORAGE_ENDPOINT_KEY, DEFAULT_KIMI_ENDPOINT) || DEFAULT_KIMI_ENDPOINT
  )
  const [passcode, setPasscode] = useState(() => readStorage(STORAGE_PASSCODE_KEY, ''))
  const [passcodeInput, setPasscodeInput] = useState(() => readStorage(STORAGE_PASSCODE_KEY, ''))
  const [endpointInput, setEndpointInput] = useState(
    () => readStorage(STORAGE_ENDPOINT_KEY, DEFAULT_KIMI_ENDPOINT) || DEFAULT_KIMI_ENDPOINT
  )
  const [showPasscode, setShowPasscode] = useState(false)
  const [modelId, setModelId] = useState(() => readStorage(STORAGE_MODEL_KEY, KIMI_MODELS[0].id))

  // Extra quick note (legacy single box kept alongside 5-module Firestore DB)
  const [personaBrief, setPersonaBrief] = useState(() => readStorage(STORAGE_PERSONA_KEY, ''))

  // Structured 5-Module Persona & Knowledge DB (synced with Firestore `persona_modules`)
  const [personaModules, setPersonaModules] = useState(() =>
    readLocalPersonaModules(DEFAULT_PERSONA_MODULES)
  )
  const [personaSyncStatus, setPersonaSyncStatus] = useState('syncing') // 'syncing' | 'cloud' | 'local'
  const [personaTab, setPersonaTab] = useState('modules') // 'modules' | 'emotions'
  const [editingModuleId, setEditingModuleId] = useState('')
  const [editingContent, setEditingContent] = useState('')
  const [savingModuleId, setSavingModuleId] = useState('')
  const [manualPreview, setManualPreview] = useState(null) // { title, file, text, loading }

  const [usePersonaDb, setUsePersonaDb] = useState(true)
  const [tokenSaverMode, setTokenSaverMode] = useState('auto') // 'auto' | 'eco' | 'full'
  const [sunoKnowledgeMode, setSunoKnowledgeMode] = useState('auto') // 'auto' | 'always' | 'off'
  const [identityLock, setIdentityLock] = useState(false)
  const [useVaultContext, setUseVaultContext] = useState(true)

  const [showSettings, setShowSettings] = useState(false)
  const [showPersonaDrawer, setShowPersonaDrawer] = useState(false)
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false)
  const [healthStatus, setHealthStatus] = useState('idle')
  const [healthNote, setHealthNote] = useState('')

  const [activeSessionId, setActiveSessionId] = useState(() => {
    const saved = readStorage(STORAGE_ACTIVE_SESSION_KEY, '')
    if (saved) return saved
    const fresh = createSessionId()
    writeStorage(STORAGE_ACTIVE_SESSION_KEY, fresh)
    return fresh
  })
  const [chatSessions, setChatSessions] = useState(() => readLocalChatSessions())
  const [chatSyncStatus, setChatSyncStatus] = useState('syncing') // 'syncing' | 'cloud' | 'saving' | 'local'
  const [loadingSessionId, setLoadingSessionId] = useState('')

  const [chatMessages, setChatMessages] = useState(() => {
    const sid = readStorage(STORAGE_ACTIVE_SESSION_KEY, '')
    const sessionMsgs = sid ? readLocalChatMessages(sid) : []
    return sessionMsgs.length > 0 ? sessionMsgs : readSavedChat()
  })
  const [draftText, setDraftText] = useState('')
  const [attachedImages, setAttachedImages] = useState([])
  const [isDragOver, setIsDragOver] = useState(false)
  const [sending, setSending] = useState(false)
  const [savingId, setSavingId] = useState('')
  const [openReasoningIds, setOpenReasoningIds] = useState(() => new Set())
  const [copiedFieldKey, setCopiedFieldKey] = useState('')

  const fileInputRef = useRef(null)
  const chatEndRef = useRef(null)

  // Sync Persona DB + Firebase Chat Archive sessions on mount
  useEffect(() => {
    let cancelled = false
    const syncPersonaDb = async () => {
      setPersonaSyncStatus('syncing')
      try {
        const cloudList = await loadCloudPersonaModules(DEFAULT_PERSONA_MODULES)
        if (!cancelled && Array.isArray(cloudList) && cloudList.length > 0) {
          setPersonaModules(cloudList)
          writeLocalPersonaModules(cloudList)
          setPersonaSyncStatus('cloud')
        }
      } catch (err) {
        console.warn('Persona DB Firestore sync fallback to local:', err)
        if (!cancelled) setPersonaSyncStatus('local')
      }
    }

    const syncChatArchive = async () => {
      setChatSyncStatus('syncing')
      try {
        const cloudSessions = await loadCloudChatSessions()
        if (cancelled) return

        // If user has legacy/local messages on activeSessionId not yet backed up to cloud, migrate them cleanly
        const currentLocal = readLocalChatMessages(activeSessionId)
        const legacyLocal = currentLocal.length > 0 ? currentLocal : readSavedChat()
        const validLocal = legacyLocal.filter((m) => !m.isError)
        const existsInCloud = cloudSessions.some((s) => s.id === activeSessionId)

        if (!existsInCloud && validLocal.length > 0) {
          const migratedHeader = await saveCloudChatTurn({
            session: { id: activeSessionId, createdAt: validLocal[0]?.createdAt || new Date().toISOString() },
            newMessages: validLocal,
            allMessages: validLocal,
          })
          if (!cancelled && migratedHeader) {
            const merged = [migratedHeader, ...cloudSessions]
            setChatSessions(merged)
            writeLocalChatSessions(merged)
            writeLocalChatMessages(activeSessionId, validLocal)
          }
        } else {
          setChatSessions(cloudSessions)
          writeLocalChatSessions(cloudSessions)
          if (existsInCloud) {
            const cloudMsgs = await loadCloudChatMessages(activeSessionId)
            if (!cancelled && cloudMsgs.length >= validLocal.length && cloudMsgs.length > 0) {
              setChatMessages(cloudMsgs)
              writeLocalChatMessages(activeSessionId, cloudMsgs)
            }
          }
        }
        if (!cancelled) setChatSyncStatus('cloud')
      } catch (err) {
        console.warn('Chat Archive Firestore sync fallback to local:', err)
        if (!cancelled) setChatSyncStatus('local')
      }
    }

    syncPersonaDb()
    syncChatArchive()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    saveChatSafely(chatMessages)
    if (activeSessionId) {
      writeLocalChatMessages(activeSessionId, chatMessages)
    }
  }, [chatMessages, activeSessionId])

  useEffect(() => {
    if (activeSessionId) writeStorage(STORAGE_ACTIVE_SESSION_KEY, activeSessionId)
  }, [activeSessionId])

  useEffect(() => {
    writeStorage(STORAGE_MODEL_KEY, modelId)
  }, [modelId])

  useEffect(() => {
    writeStorage(STORAGE_PERSONA_KEY, personaBrief)
  }, [personaBrief])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [chatMessages.length, sending])

  const enabledPersonaCount = useMemo(
    () => personaModules.filter((m) => m.enabled).length,
    [personaModules]
  )

  const heroEmotionId = useMemo(() => {
    if (sending) return 'thinking'
    for (let i = chatMessages.length - 1; i >= 0; i--) {
      if (chatMessages[i]?.role === 'assistant' && chatMessages[i]?.emotion) {
        return chatMessages[i].emotion
      }
    }
    return 'greeting'
  }, [sending, chatMessages])

  const vaultSummary = useMemo(() => {
    if (!useVaultContext || !items.length) return ''
    return items
      .slice(0, 12)
      .map((it, idx) => {
        const tags = Array.isArray(it.tags) && it.tags.length ? it.tags.slice(0, 5).join(', ') : '-'
        return `${idx + 1}. [${it.category || 'main'} | ${it.tool || 'AI'}] ${it.title} (Tags: ${tags})`
      })
      .join('\n')
  }, [useVaultContext, items])

  const categoryLabelMap = useMemo(() => {
    const map = new Map()
    for (const c of categories) map.set(c.id, c.label)
    return map
  }, [categories])

  const checkHealth = async (targetUrl = endpointUrl) => {
    const cleanUrl = (targetUrl || '').trim()
    if (!cleanUrl) return
    setHealthStatus('checking')
    setHealthNote('กำลังเชื่อมต่อ AWS Lambda (ap-southeast-2)...')
    try {
      const res = await fetch(cleanUrl, { method: 'GET' })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data?.ok) {
        setHealthStatus('ready')
        setHealthNote(`เชื่อมต่อ AWS พร้อมใช้งาน (${data.defaultModel || modelId})`)
      } else {
        setHealthStatus('error')
        setHealthNote(data?.error || `HTTP ${res.status}`)
      }
    } catch (err) {
      setHealthStatus('error')
      setHealthNote(err?.message || 'ไม่สามารถเชื่อมต่อ Endpoint ได้')
    }
  }

  const handleSaveConnection = (e) => {
    e?.preventDefault()
    const cleanUrl = endpointInput.trim() || DEFAULT_KIMI_ENDPOINT
    const cleanCode = passcodeInput.trim()
    setEndpointUrl(cleanUrl)
    setEndpointInput(cleanUrl)
    setPasscode(cleanCode)
    writeStorage(STORAGE_ENDPOINT_KEY, cleanUrl)
    writeStorage(STORAGE_PASSCODE_KEY, cleanCode)
    flash?.('บันทึกการเชื่อมต่อ จ๋องแจ๋ง (AWS Bedrock) เรียบร้อยแล้ว')
    checkHealth(cleanUrl)
  }

  const handleToggleModule = async (modId) => {
    const updated = personaModules.map((m) =>
      m.id === modId ? { ...m, enabled: !m.enabled, updatedAt: new Date().toISOString() } : m
    )
    setPersonaModules(updated)
    writeLocalPersonaModules(updated)
    const target = updated.find((m) => m.id === modId)
    if (!target) return
    try {
      await saveCloudPersonaModule(target)
      setPersonaSyncStatus('cloud')
      flash?.(`${target.enabled ? 'เปิดใช้' : 'ปิด'}โมดูล "${target.title}" แล้ว`)
    } catch {
      setPersonaSyncStatus('local')
      flash?.('อัปเดตในเครื่องแล้ว (รอซิงค์ Cloud)')
    }
  }

  const handleStartEditModule = (mod) => {
    if (editingModuleId === mod.id) {
      setEditingModuleId('')
      setEditingContent('')
      return
    }
    setEditingModuleId(mod.id)
    setEditingContent(mod.content || '')
  }

  const handleSaveModuleContent = async (modId) => {
    const target = personaModules.find((m) => m.id === modId)
    if (!target || savingModuleId) return
    setSavingModuleId(modId)
    const nextMod = {
      ...target,
      content: editingContent,
      updatedAt: new Date().toISOString(),
    }
    const updated = personaModules.map((m) => (m.id === modId ? nextMod : m))
    setPersonaModules(updated)
    writeLocalPersonaModules(updated)
    try {
      await saveCloudPersonaModule(nextMod)
      setPersonaSyncStatus('cloud')
      flash?.(`บันทึก "${target.title}" ลงฐานข้อมูล Firebase Cloud แล้ว`)
      setEditingModuleId('')
    } catch (err) {
      setPersonaSyncStatus('local')
      flash?.(`บันทึกลงเครื่องแล้ว (Cloud Error: ${err?.message || 'offline'})`)
    } finally {
      setSavingModuleId('')
    }
  }

  const handleResetModuleToDefault = async (modId) => {
    const def = DEFAULT_PERSONA_MODULES.find((d) => d.id === modId)
    if (!def) return
    setSavingModuleId(modId)
    const updated = personaModules.map((m) =>
      m.id === modId ? { ...def, updatedAt: new Date().toISOString() } : m
    )
    setPersonaModules(updated)
    writeLocalPersonaModules(updated)
    if (editingModuleId === modId) {
      setEditingContent(def.content)
    }
    try {
      await saveCloudPersonaModule(def)
      setPersonaSyncStatus('cloud')
      flash?.(`รีเซ็ต "${def.title}" กลับเป็นต้นฉบับแล้ว`)
    } catch {
      setPersonaSyncStatus('local')
    } finally {
      setSavingModuleId('')
    }
  }

  const handleDownloadMarkdown = async (mod) => {
    if (mod.manualUrl) {
      try {
        const res = await fetch(mod.manualUrl)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const text = await res.text()
        const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = mod.manualFile || `${mod.id}.md`
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
        flash?.(`ดาวน์โหลดไฟล์คู่มือ ${mod.manualFile} เรียบร้อย`)
        return
      } catch {
        // Fallback to module content below
      }
    }
    const blob = new Blob([mod.content || ''], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = mod.manualFile || `${mod.id}.md`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    flash?.(`ดาวน์โหลดไฟล์ ${mod.manualFile || mod.id + '.md'} เรียบร้อย`)
  }

  const handlePreviewManual = async (mod) => {
    setManualPreview({
      title: mod.title,
      file: mod.manualFile || `${mod.id}.md`,
      text: '',
      loading: true,
    })
    if (mod.manualUrl) {
      try {
        const res = await fetch(mod.manualUrl)
        if (res.ok) {
          const raw = await res.text()
          const maxChars = 65000
          const truncated =
            raw.length > maxChars
              ? `${raw.slice(0, maxChars)}\n\n... [แสดงตัวอย่าง ${maxChars.toLocaleString()} อักษรแรก จากทั้งหมด ${raw.length.toLocaleString()} อักษร — กดปุ่ม "ดาวน์โหลด .md ฉบับเต็ม" เพื่อเปิดอ่านทั้งหมด]`
              : raw
          setManualPreview({
            title: mod.title,
            file: mod.manualFile || `${mod.id}.md`,
            text: truncated,
            loading: false,
            mod,
          })
          return
        }
      } catch {
        // fallback to stored content
      }
    }
    setManualPreview({
      title: mod.title,
      file: mod.manualFile || `${mod.id}.md`,
      text: mod.content || '',
      loading: false,
      mod,
    })
  }

  const handleAttachFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f?.type?.startsWith('image/'))
    if (!files.length) return
    const slotsLeft = Math.max(0, 3 - attachedImages.length)
    if (slotsLeft === 0) {
      flash?.('แนบภาพได้สูงสุด 3 รูปต่อข้อความ')
      return
    }
    const nextBatch = []
    for (const file of files.slice(0, slotsLeft)) {
      try {
        const visionDataUrl = await fileToLocalPreview(file, 1024)
        const vaultThumb = await fileToLocalPreview(file, 760)
        const parsed = dataUrlToPayloadImage(visionDataUrl, file.type)
        if (parsed) {
          nextBatch.push({
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            dataUrl: parsed.dataUrl,
            base64: parsed.base64,
            format: parsed.format,
            vaultThumb: vaultThumb || parsed.dataUrl,
            name: file.name || 'image.jpg',
          })
        }
      } catch {
        flash?.(`ไม่สามารถอ่านภาพ ${file.name} ได้`)
      }
    }
    if (nextBatch.length) {
      setAttachedImages((curr) => [...curr, ...nextBatch].slice(0, 3))
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handlePaste = async (e) => {
    const clipItems = Array.from(e.clipboardData?.items || [])
    const imgFiles = clipItems
      .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
      .map((it) => it.getAsFile())
      .filter(Boolean)
    if (imgFiles.length > 0) {
      e.preventDefault()
      await handleAttachFiles(imgFiles)
      flash?.(`วางภาพจากคลิปบอร์ดแล้ว (${imgFiles.length} รูป)`)
    }
  }

  const findLatestImageForPrompt = (upToIndex) => {
    for (let i = upToIndex; i >= 0; i--) {
      const m = chatMessages[i]
      if (m?.role === 'user' && Array.isArray(m.images)) {
        const valid = m.images.find((im) => im.vaultThumb || im.dataUrl)
        if (valid) return valid.vaultThumb || valid.dataUrl
      }
    }
    return ''
  }

  const handleSend = async (overrideText = null, overrideMode = null) => {
    if (sending) return
    const textToSend = (overrideText !== null ? overrideText : draftText).trim()
    const currentImages = [...attachedImages]

    if (!textToSend && currentImages.length === 0) {
      flash?.('กรุณาพิมพ์คำสั่งหรือแนบรูปภาพให้จ๋องแจ๋งช่วยวิเคราะห์ก่อนครับ')
      return
    }

    if (!passcode.trim()) {
      setShowSettings(true)
      flash?.('กรุณาใส่รหัสเชื่อมต่อ AWS (Passcode) ด้านบนก่อนส่งข้อความครับ')
      return
    }

    const detectedMusic =
      overrideMode === 'suno' ||
      sunoKnowledgeMode === 'always' ||
      (sunoKnowledgeMode === 'auto' && detectMusicIntentClient(textToSend))

    const effectiveMode =
      overrideMode || (currentImages.length > 0 ? 'analyze_image' : detectedMusic ? 'suno' : 'chat')

    const userMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: textToSend || 'วิเคราะห์ภาพนี้และแตกเป็นพรอมต์สำหรับบันทึกลงคลังให้หน่อยครับ',
      images: currentImages.map((im) => ({
        format: im.format,
        dataUrl: im.dataUrl,
        vaultThumb: im.vaultThumb,
      })),
      createdAt: new Date().toISOString(),
    }

    const nextHistory = [...chatMessages, userMsg]
    setChatMessages(nextHistory)
    if (overrideText === null) setDraftText('')
    setAttachedImages([])
    setSending(true)

    try {
      const cleanHistory = nextHistory.filter((m) => !m.isError)
      // Full history lives in Firebase Firestore; API receives only short window + compact rollingSummary
      const windowSize = tokenSaverMode === 'full' ? 12 : 4
      const sessionSummary = buildRollingSessionSummary(cleanHistory, windowSize)
      const payloadMessages = cleanHistory.slice(-windowSize).map((m) => ({
        role: m.role,
        text: m.text,
        images:
          m.role === 'user' && Array.isArray(m.images)
            ? m.images
                .filter((im) => !im.stripped && im.dataUrl)
                .map((im) => {
                  const parsed = dataUrlToPayloadImage(im.dataUrl)
                  return parsed ? { format: parsed.format, base64: parsed.base64 } : null
                })
                .filter(Boolean)
            : undefined,
      }))

      // Send only enabled IDs + diffs from defaults to avoid uploading 50 KB+ unchanged markdown on every chat turn
      const defaultMap = new Map(DEFAULT_PERSONA_MODULES.map((d) => [d.id, d.content]))
      const enabledModuleIds = usePersonaDb
        ? personaModules.filter((m) => m.enabled).map((m) => m.id)
        : []
      const personaOverrides = {}
      if (usePersonaDb) {
        for (const m of personaModules) {
          if (m.enabled && m.content && m.content !== defaultMap.get(m.id)) {
            personaOverrides[m.id] = m.content
          }
        }
      }

      const res = await fetch(endpointUrl.trim() || DEFAULT_KIMI_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-vault-passcode': passcode.trim(),
        },
        body: JSON.stringify({
          modelId,
          mode: effectiveMode,
          tokenSaverMode,
          identityLock,
          usePersonaDb,
          sunoKnowledgeMode,
          enabledModuleIds,
          personaOverrides,
          personaBrief: usePersonaDb ? personaBrief : '',
          sessionSummary,
          vaultSummary,
          messages: payloadMessages,
        }),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) {
        if (res.status === 401) {
          setShowSettings(true)
        }
        throw new Error(data?.error || `AWS Lambda HTTP ${res.status}`)
      }

      const assistantMsg = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: data.reply || 'ได้รับคำตอบเรียบร้อยแล้ว',
        emotion: data.emotion || (detectedMusic ? 'music' : 'confident'),
        reasoning: data.reasoning || '',
        extractedPrompt: data.extractedPrompt || null,
        sunoMeta: data.sunoMeta || null,
        promptTier: data.promptTier || '',
        modelId: data.modelId || modelId,
        usage: data.usage || null,
        latencyMs: data.metrics?.latencyMs || null,
        createdAt: new Date().toISOString(),
      }

      const updatedMessages = [...nextHistory, assistantMsg]
      setChatMessages(updatedMessages)
      setHealthStatus('ready')
      setHealthNote('เชื่อมต่อ AWS Bedrock สำเร็จ')

      // Back up new user + assistant messages to Firebase Firestore asynchronously
      const existingSess = chatSessions.find((s) => s.id === activeSessionId) || {
        id: activeSessionId,
        createdAt: userMsg.createdAt,
      }
      setChatSyncStatus('saving')
      saveCloudChatTurn({
        session: existingSess,
        newMessages: [userMsg, assistantMsg],
        allMessages: updatedMessages,
      })
        .then((savedSession) => {
          if (savedSession) {
            setChatSessions((prev) => {
              const merged = [savedSession, ...prev.filter((s) => s.id !== savedSession.id)]
              writeLocalChatSessions(merged)
              return merged
            })
          }
          setChatSyncStatus('cloud')
        })
        .catch(() => setChatSyncStatus('local'))
    } catch (err) {
      const errMsg = err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ AWS'
      setChatMessages((curr) => [
        ...curr,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          isError: true,
          emotion: 'apologetic',
          text: `ขออภัย จ๋องแจ๋งเชื่อมต่อระบบไม่สำเร็จ: ${errMsg}`,
          createdAt: new Date().toISOString(),
        },
      ])
      flash?.(errMsg)
    } finally {
      setSending(false)
    }
  }

  const handleCopyValue = async (key, value) => {
    const ok = await onCopyText?.(value, 'คัดลอกข้อความเรียบร้อยแล้ว')
    if (ok !== false) {
      setCopiedFieldKey(key)
      setTimeout(() => setCopiedFieldKey((curr) => (curr === key ? '' : curr)), 2000)
    }
  }

  const handleQuickSave = async (msg, msgIdx) => {
    const ext = msg?.extractedPrompt
    if (!ext || savingId) return
    setSavingId(msg.id)
    try {
      const thumb = findLatestImageForPrompt(msgIdx)
      await onQuickSavePrompt?.({
        title: ext.title || 'พรอมต์สร้างโดยจ๋องแจ๋ง',
        promptText: ext.promptText || '',
        negativePrompt: ext.negativePrompt || '',
        category: ext.category || 'main',
        folder: '',
        tool: ext.tool || 'GPT-Image 2.5',
        tags: Array.isArray(ext.tags) ? ext.tags : [],
        notes: [
          ext.notes || '',
          ext.aspectRatio ? `Aspect Ratio: ${ext.aspectRatio}` : '',
        ]
          .filter(Boolean)
          .join(' • '),
        imageUrls: thumb ? [thumb] : [],
        imageFile: null,
        precompressedPreview: thumb || '',
      })
    } finally {
      setSavingId('')
    }
  }

  const handleOpenInEditor = (msg, msgIdx) => {
    const ext = msg?.extractedPrompt
    if (!ext) return
    const thumb = findLatestImageForPrompt(msgIdx)
    onImportToEditor?.({
      title: ext.title || 'พรอมต์สร้างโดยจ๋องแจ๋ง',
      promptText: ext.promptText || '',
      negativePrompt: ext.negativePrompt || '',
      category: ext.category || 'main',
      folder: '',
      tool: ext.tool || 'GPT-Image 2.5',
      tags: Array.isArray(ext.tags) ? ext.tags : [],
      notes: [
        ext.notes || '',
        ext.aspectRatio ? `Aspect Ratio: ${ext.aspectRatio}` : '',
      ]
        .filter(Boolean)
        .join(' • '),
      imageUrls: thumb ? [thumb] : [],
    })
  }

  const handleStartNewChat = () => {
    const nextId = createSessionId()
    setActiveSessionId(nextId)
    setChatMessages([])
    setAttachedImages([])
    setOpenReasoningIds(new Set())
    setShowHistoryDrawer(false)
    flash?.('เริ่มห้องแชทใหม่แล้ว (แชทเดิมยังถูกสำรองไว้ใน Firebase คลังแชท)')
  }

  const handleSelectSession = async (sess) => {
    if (!sess?.id || loadingSessionId) return
    setLoadingSessionId(sess.id)
    const cached = readLocalChatMessages(sess.id)
    setActiveSessionId(sess.id)
    if (cached.length > 0) setChatMessages(cached)
    try {
      const cloudMsgs = await loadCloudChatMessages(sess.id)
      if (cloudMsgs.length > 0) {
        setChatMessages(cloudMsgs)
        writeLocalChatMessages(sess.id, cloudMsgs)
      }
      setChatSyncStatus('cloud')
    } catch {
      if (cached.length === 0) flash?.('ไม่พบข้อความหรือขาดการเชื่อมต่อ Cloud')
    } finally {
      setLoadingSessionId('')
      setShowHistoryDrawer(false)
    }
  }

  const handleDeleteSession = async (sessId, e) => {
    e?.stopPropagation()
    setChatSessions((prev) => prev.filter((s) => s.id !== sessId))
    await deleteCloudChatSession(sessId)
    if (sessId === activeSessionId) {
      const freshId = createSessionId()
      setActiveSessionId(freshId)
      setChatMessages([])
    }
    flash?.('ลบห้องแชทออกจากคลัง Firebase แล้ว')
  }

  const toggleReasoning = (id) => {
    setOpenReasoningIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const heroEmotion = getEmotionMeta(heroEmotionId)

  return (
    <section className="kimi-studio-shell">
      {/* 1. Studio Header Card */}
      <div className="kimi-hero-card">
        <div className="kimi-hero-left">
          <div className="jongjang-hero-avatar-wrap" title={`อารมณ์ปัจจุบัน: ${heroEmotion.label}`}>
            <EmotionAvatar emotionId={heroEmotionId} size={68} className="kimi-mascot-icon" />
            <span className="jongjang-hero-emotion-badge">
              {heroEmotion.emoji} {heroEmotion.label}
            </span>
          </div>
          <div className="kimi-hero-info">
            <div className="kimi-badge-row">
              <span className="kimi-aws-pill">Kimi K3.1 Bedrock</span>
              <span className={`kimi-conn-pill status-${healthStatus}`}>
                {passcode ? (healthStatus === 'ready' ? 'พร้อมใช้งาน' : 'ตั้งรหัสแล้ว') : 'รอใส่รหัสเชื่อมต่อ'}
              </span>
              <span className={`kimi-conn-pill ${chatSyncStatus === 'cloud' ? 'status-ready' : ''}`}>
                {chatSyncStatus === 'cloud'
                  ? `☁️ แชทซิงค์ Firebase (${chatSessions.length})`
                  : chatSyncStatus === 'saving'
                  ? 'กำลังแบคอัพ...'
                  : '☁️ แชทออฟไลน์'}
              </span>
            </div>
            <h2>จ๋องแจ๋ง AI Studio</h2>
            <p>
              MIX-IMAGE Art &amp; Audio • วิเคราะห์ภาพ แตกพรอมต์ และแต่งเพลง Suno v6
            </p>
          </div>
        </div>

        <div className="kimi-hero-actions">
          <select
            className="kimi-model-select"
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            aria-label="เลือกโมเดลสมองของจ๋องแจ๋ง"
          >
            {KIMI_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`kimi-top-btn ${showHistoryDrawer ? 'active' : ''}`}
            onClick={() => setShowHistoryDrawer((p) => !p)}
            title="เปิดคลังประวัติแชทที่แบคอัพไว้บน Firebase Firestore"
          >
            <ThreeDIcon name="07_history" size={18} />
            <span>คลังแชท ({chatSessions.length})</span>
          </button>

          <button
            type="button"
            className={`kimi-top-btn ${showPersonaDrawer ? 'active' : ''}`}
            onClick={() => setShowPersonaDrawer((p) => !p)}
            title="จัดการฐานข้อมูล Persona & คู่มือ Suno v6 และ 20 ท่าทางอารมณ์"
          >
            <ThreeDIcon name="81_mascot-greeting" size={20} />
            <span>Persona ({enabledPersonaCount}/5)</span>
          </button>

          <button
            type="button"
            className={`kimi-top-btn ${showSettings || !passcode ? 'active' : ''}`}
            onClick={() => setShowSettings((p) => !p)}
            title="ตั้งค่า AWS Endpoint และรหัสเชื่อมต่อ"
          >
            <ThreeDIcon name="09_settings" size={20} />
            <span>ตั้งค่า AWS</span>
          </button>

          {chatMessages.length > 0 && (
            <button
              type="button"
              className="kimi-top-btn"
              onClick={handleStartNewChat}
              title="เริ่มห้องใหม่แบบ 0 tokens โดยยังเก็บห้องเก่าไว้ใน Firebase"
            >
              <ThreeDIcon name="78_utility-refresh" size={18} />
              <span>+ ห้องใหม่</span>
            </button>
          )}
        </div>
      </div>

      {/* 1b. Firebase Chat Archive Drawer */}
      {showHistoryDrawer && (
        <div className="kimi-config-card jongjang-history-card">
          <div className="kimi-config-head">
            <div>
              <strong>🕒 คลังแชทที่แบคอัพไว้บน Firebase Firestore ({chatSessions.length} ห้อง)</strong>
              <span>
                ประวัติเต็มทุกห้องเก็บบน Cloud ปลอดภัย — เวลาคุยต่อ ระบบส่งให้โมเดลเฉพาะ 4 ข้อความล่าสุด + สรุปย่อเพื่อประหยัดโทเคน
              </span>
            </div>
            <div className="jongjang-persona-tabs">
              <button type="button" className="kimi-top-btn" onClick={handleStartNewChat}>
                <span>➕ เปิดห้องใหม่ (0 โทเคนเก่า)</span>
              </button>
              <button type="button" className="secondary-button" onClick={() => setShowHistoryDrawer(false)}>
                พับเก็บ
              </button>
            </div>
          </div>

          {chatSessions.length === 0 ? (
            <p className="jongjang-history-empty">
              ยังไม่มีประวัติแชทที่แบคอัพ — ทันทีที่ลูกพี่ส่งข้อความแรก แชทจะถูกบันทึกลง Firestore อัตโนมัติครับ
            </p>
          ) : (
            <div className="jongjang-history-list">
              {chatSessions.map((sess) => {
                const isActive = sess.id === activeSessionId
                return (
                  <div
                    key={sess.id}
                    className={`jongjang-history-item ${isActive ? 'is-active' : ''}`}
                    onClick={() => handleSelectSession(sess)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleSelectSession(sess)
                    }}
                  >
                    <div className="jongjang-history-item-main">
                      <div className="jongjang-history-title-row">
                        <EmotionAvatar emotionId={sess.lastEmotion || 'greeting'} size={22} />
                        <strong>{sess.title}</strong>
                        {isActive && <span className="kimi-ext-pill">กำลังเปิดอยู่</span>}
                      </div>
                      {sess.preview && <p className="jongjang-history-preview">{sess.preview}</p>}
                      <div className="jongjang-module-badges">
                        <span className="kimi-ext-pill">{sess.messageCount} ข้อความ</span>
                        {sess.totalTokens > 0 && (
                          <span className="kimi-ext-pill">{sess.totalTokens.toLocaleString()} tokens รวม</span>
                        )}
                        {sess.rollingSummary && <span className="kimi-ext-pill">🧠 มีสรุปความจำย่อ</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="kimi-mini-copy"
                      onClick={(e) => handleDeleteSession(sess.id, e)}
                      title="ลบห้องแชทนี้"
                    >
                      {loadingSessionId === sess.id ? '...' : 'ลบ'}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. AWS Connection & Passcode Setup Drawer */}
      {(showSettings || !passcode) && (
        <form className="kimi-config-card" onSubmit={handleSaveConnection}>
          <div className="kimi-config-head">
            <div>
              <strong>🔐 เชื่อมต่อ AWS Lambda Proxy สำหรับ จ๋องแจ๋ง (`mix-prompt-kimi-assistant`)</strong>
              <span>รหัสผ่านถูกตรวจสอบแบบ Hash บน AWS Lambda และเก็บเฉพาะในเบราว์เซอร์ของคุณเท่านั้น</span>
            </div>
            {healthNote && <span className={`kimi-health-msg ${healthStatus}`}>{healthNote}</span>}
          </div>

          <div className="kimi-config-grid">
            <label className="kimi-config-field">
              <span>รหัสผ่านเชื่อมต่อจ๋องแจ๋ง AWS (Passcode)</span>
              <div className="kimi-passcode-row">
                <input
                  type={showPasscode ? 'text' : 'password'}
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="วางรหัส MIX-KIMI-... ของคุณที่นี่"
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="kimi-eye-btn"
                  onClick={() => setShowPasscode((p) => !p)}
                  aria-label="แสดงหรือซ่อนรหัส"
                >
                  <Icon name={showPasscode ? 'eye-off' : 'eye'} />
                </button>
              </div>
            </label>

            <label className="kimi-config-field">
              <span>AWS Lambda Function URL</span>
              <input
                type="url"
                value={endpointInput}
                onChange={(e) => setEndpointInput(e.target.value)}
                placeholder="https://...lambda-url.ap-southeast-2.on.aws/"
              />
            </label>
          </div>

          <div className="kimi-config-actions">
            <button type="submit" className="primary-button">
              <ThreeDIcon name="58_state-success" size={18} />
              <span>บันทึก &amp; ทดสอบการเชื่อมต่อ</span>
            </button>
            {passcode && (
              <button type="button" className="secondary-button" onClick={() => setShowSettings(false)}>
                ซ่อนแผงตั้งค่า
              </button>
            )}
          </div>
        </form>
      )}

      {/* 3. Structured 5-Module Persona DB & 20-Emotion Expression Panel */}
      {showPersonaDrawer && (
        <div className="kimi-config-card kimi-persona-card">
          <div className="kimi-config-head">
            <div>
              <strong>🧬 ฐานข้อมูล Persona, SOP, โปรไฟล์ลูกพี่ &amp; คู่มือ Suno v6</strong>
              <span>
                จัดเก็บลง Cloud Firestore (`persona_modules`) และเชื่อมเข้าฐานความรู้ของจ๋องแจ๋งบน AWS Bedrock
              </span>
            </div>
            <div className="jongjang-persona-tabs">
              <button
                type="button"
                className={`kimi-top-btn ${personaTab === 'modules' ? 'active' : ''}`}
                onClick={() => setPersonaTab('modules')}
              >
                <span>📚 5 โมดูลความรู้</span>
              </button>
              <button
                type="button"
                className={`kimi-top-btn ${personaTab === 'emotions' ? 'active' : ''}`}
                onClick={() => setPersonaTab('emotions')}
              >
                <span>🎭 20 ท่าทางอารมณ์</span>
              </button>
              <button type="button" className="secondary-button" onClick={() => setShowPersonaDrawer(false)}>
                พับเก็บ
              </button>
            </div>
          </div>

          {personaTab === 'modules' ? (
            <>
              <div className="jongjang-modules-grid">
                {personaModules.map((mod) => {
                  const isEditing = editingModuleId === mod.id
                  return (
                    <div key={mod.id} className={`jongjang-module-card ${mod.enabled ? 'is-enabled' : 'is-disabled'}`}>
                      <div className="jongjang-module-top">
                        <label className="jongjang-module-check">
                          <input
                            type="checkbox"
                            checked={Boolean(mod.enabled)}
                            onChange={() => handleToggleModule(mod.id)}
                          />
                          <div>
                            <strong>{mod.title}</strong>
                            <div className="jongjang-module-badges">
                              <span className="kimi-ext-pill">{mod.badge}</span>
                              <span className="kimi-ext-pill">
                                {mod.activation === 'always' ? '🔒 ตัวตนหลัก ใช้งานตลอด' : '🎵 โหลดเมื่อทำเพลง / Suno'}
                              </span>
                              <span className="kimi-ext-pill">
                                ฉบับเต็ม {formatBytes(mod.fullSizeBytes || mod.content?.length)}
                              </span>
                            </div>
                          </div>
                        </label>

                        <div className="jongjang-module-btns">
                          <button
                            type="button"
                            className="kimi-mini-copy"
                            onClick={() => handlePreviewManual(mod)}
                            title="เปิดดูเนื้อหา .md"
                          >
                            📖 อ่าน .md
                          </button>
                          <button
                            type="button"
                            className="kimi-mini-copy"
                            onClick={() => handleDownloadMarkdown(mod)}
                            title="ดาวน์โหลดไฟล์ .md"
                          >
                            ⬇️ โหลด .md
                          </button>
                          <button
                            type="button"
                            className="kimi-mini-copy"
                            onClick={() => handleStartEditModule(mod)}
                          >
                            {isEditing ? 'ปิดตัวแก้ไข' : '✏️ แก้ไข'}
                          </button>
                        </div>
                      </div>

                      <p className="jongjang-module-desc">{mod.description}</p>

                      {isEditing && (
                        <div className="jongjang-module-editor">
                          <textarea
                            className="kimi-persona-textarea"
                            rows={8}
                            value={editingContent}
                            onChange={(e) => setEditingContent(e.target.value)}
                          />
                          <div className="kimi-config-actions">
                            <button
                              type="button"
                              className="primary-button"
                              disabled={savingModuleId === mod.id}
                              onClick={() => handleSaveModuleContent(mod.id)}
                            >
                              <span>{savingModuleId === mod.id ? 'กำลังบันทึก...' : '💾 บันทึกทับขึ้น Cloud'}</span>
                            </button>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => handleResetModuleToDefault(mod.id)}
                            >
                              ↺ คืนค่าต้นฉบับไฟล์แนบ
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              <div className="jongjang-extra-brief">
                <span className="jongjang-extra-label">
                  ✏️ โน้ตเสริมเฉพาะรอบนี้ (เพิ่มต่อท้ายข้อมูลทั้ง 5 โมดูลชั่วคราว):
                </span>
                <textarea
                  className="kimi-persona-textarea"
                  rows={2}
                  value={personaBrief}
                  onChange={(e) => setPersonaBrief(e.target.value)}
                  placeholder="ตัวอย่าง: วันนี้เน้นงานโปสเตอร์คอนเสิร์ตสัดส่วน 4:5 โทนเข้ม หรูหรา หรือเพลงแนว Cyber-Molam..."
                />
              </div>
            </>
          ) : (
            <div className="jongjang-emotions-panel">
              <div className="jongjang-emotion-notice">
                <strong>🎭 ระบบสลับท่าทางจ๋องแจ๋ง 20 อารมณ์ (พร้อมรับไฟล์ PNG 20 ท่าทาง)</strong>
                <p>
                  จ๋องแจ๋งจะเลือก <code>emotionId</code> ให้ตรงกับน้ำเสียงของคำตอบแต่ละครั้งโดยอัตโนมัติ (เช่น ดีใจ, วิเคราะห์, แต่งเพลง, ทักท้วงความเสี่ยง) — หากวางไฟล์ PNG ชื่อ{' '}
                  <code>public/icons/mascot/emotions/01_idle.png</code> ถึง <code>20_celebrate.png</code> ระบบจะแสดงรูปท่าทางทั้ง 20 แบบทันที (ตอนนี้แสดงไอคอน 3D ประจำระบบรอรับไฟล์อยู่ครับ)
                </p>
              </div>
              <div className="jongjang-emotions-grid">
                {JONGJANG_EMOTIONS.map((emo) => (
                  <div key={emo.id} className="jongjang-emotion-card">
                    <EmotionAvatar emotionId={emo.id} size={42} />
                    <div>
                      <strong>
                        {emo.num}. {emo.emoji} {emo.label}
                      </strong>
                      <span>
                        <code>{emo.num}_{emo.id}.png</code> • {emo.hint}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Full Markdown Manual Viewer Modal */}
      {manualPreview && (
        <div className="jongjang-manual-modal-backdrop" onClick={() => setManualPreview(null)}>
          <div className="jongjang-manual-modal" onClick={(e) => e.stopPropagation()}>
            <div className="jongjang-manual-head">
              <div>
                <strong>{manualPreview.title}</strong>
                <span>ไฟล์: {manualPreview.file}</span>
              </div>
              <div className="jongjang-module-btns">
                {manualPreview.mod && (
                  <button
                    type="button"
                    className="kimi-mini-copy"
                    onClick={() => handleDownloadMarkdown(manualPreview.mod)}
                  >
                    ⬇️ ดาวน์โหลด .md ฉบับเต็ม
                  </button>
                )}
                <button type="button" className="kimi-mini-copy" onClick={() => setManualPreview(null)}>
                  ✕ ปิด
                </button>
              </div>
            </div>
            <pre className="jongjang-manual-pre">
              {manualPreview.loading ? 'กำลังโหลดไฟล์ .md...' : manualPreview.text}
            </pre>
          </div>
        </div>
      )}

      {/* 4. Memory, Suno & Extraction Mode Toggles */}
      <div className="kimi-controls-bar">
        <label className={`kimi-toggle-pill ${identityLock ? 'active' : ''}`}>
          <input
            type="checkbox"
            checked={identityLock}
            onChange={(e) => setIdentityLock(e.target.checked)}
          />
          <span>🔒 ล็อคใบหน้า</span>
        </label>

        <label className={`kimi-toggle-pill ${usePersonaDb ? 'active' : ''}`}>
          <input
            type="checkbox"
            checked={usePersonaDb}
            onChange={(e) => setUsePersonaDb(e.target.checked)}
          />
          <span>🧬 Persona ({enabledPersonaCount}/5)</span>
        </label>

        <button
          type="button"
          className={`kimi-toggle-pill ${tokenSaverMode !== 'full' ? 'active' : ''}`}
          onClick={() =>
            setTokenSaverMode((curr) => (curr === 'auto' ? 'eco' : curr === 'eco' ? 'full' : 'auto'))
          }
          title="อัตโนมัติ: ตอบสั้นใช้น้อย ~900 tokens และเปิดความรู้เต็มเฉพาะตอนทำภาพ/Suno"
        >
          <span>
            ⚡ โทเคน:{' '}
            {tokenSaverMode === 'auto'
              ? 'อัตโนมัติ'
              : tokenSaverMode === 'eco'
              ? 'ประหยัดสุด'
              : 'ฉบับเต็ม'}
          </span>
        </button>

        <button
          type="button"
          className={`kimi-toggle-pill ${sunoKnowledgeMode !== 'off' ? 'active' : ''}`}
          onClick={() =>
            setSunoKnowledgeMode((curr) => (curr === 'auto' ? 'always' : curr === 'always' ? 'off' : 'auto'))
          }
          title="สลับโหมดใช้คู่มือ Suno v6 139 หน้า & เติมวิญญาณเพลง AI"
        >
          <span>
            🎵 Suno v6:{' '}
            {sunoKnowledgeMode === 'auto'
              ? 'อัตโนมัติ'
              : sunoKnowledgeMode === 'always'
              ? 'เปิดตลอด'
              : 'ปิด'}
          </span>
        </button>

        <label className={`kimi-toggle-pill ${useVaultContext ? 'active' : ''}`}>
          <input
            type="checkbox"
            checked={useVaultContext}
            onChange={(e) => setUseVaultContext(e.target.checked)}
          />
          <span>📚 คลัง ({Math.min(12, items.length)})</span>
        </label>
      </div>

      {/* 5. Chat Conversation Area */}
      <div className="kimi-chat-board">
        {chatMessages.length === 0 ? (
          <div className="kimi-empty-welcome">
            <EmotionAvatar emotionId="greeting" size={76} />
            <h3>สวัสดีครับลูกพี่! จ๋องแจ๋งพร้อมช่วยวิเคราะห์ภาพ แตกพรอมต์ และแต่งเพลง Suno v6 แล้ว</h3>
            <p>
              โหลดฐานข้อมูล Persona, SOP 6 ขั้น, โปรไฟล์ MIX-IMAGE และคู่มือ Suno v6 ฉบับ 139 หน้าเรียบร้อย ลากรูปมาวาง, `Ctrl+V` หรือพิมพ์โจทย์ได้เลย
            </p>
            <div className="kimi-starter-chips">
              <button
                type="button"
                className="kimi-starter-chip"
                onClick={() => fileInputRef.current?.click()}
              >
                🖼️ แนบรูปให้จ๋องแจ๋งแกะพรอมต์
              </button>
              <button
                type="button"
                className="kimi-starter-chip"
                onClick={() =>
                  setDraftText(
                    'ช่วยแต่งเพลงไทยสไตล์ R&B / Pop Ballad เศร้าลึกเกี่ยวกับฝนตกคืนเหงาบน Suno v6 พร้อม Style Prompt, Exclude Styles และเนื้อ 2 ชุด (ฉบับเผยแพร่ + สะกดตามเสียง)'
                  )
                }
              >
                🎵 ทดลองแต่งเพลง Suno v6 + คำอ่านไทย
              </button>
              <button
                type="button"
                className="kimi-starter-chip"
                onClick={() =>
                  setDraftText(
                    'ช่วยคิดพรอมต์ Key Visual สไตล์ Cyberpunk Sci-Fi ให้ร้าน MIX-IMAGE Art & Audio 1 ชุดที่ดีที่สุด'
                  )
                }
              >
                💡 คิด Key Visual ตามโปรไฟล์ MIX-IMAGE
              </button>
            </div>
          </div>
        ) : (
          <div className="kimi-messages-list">
            {chatMessages.map((msg, idx) => {
              const emo = msg.role === 'assistant' ? getEmotionMeta(msg.emotion || 'idle') : null
              const isSoundPrompt = msg.extractedPrompt?.category === 'sound'
              return (
                <article
                  key={msg.id}
                  className={`kimi-msg-row ${msg.role === 'user' ? 'is-user' : 'is-assistant'} ${msg.isError ? 'is-error' : ''}`}
                >
                  <div className="kimi-msg-avatar" title={emo ? `ท่าทาง: ${emo.label}` : 'ลูกพี่'}>
                    {msg.role === 'user' ? (
                      <ThreeDIcon name="80_mascot-idle" size={32} />
                    ) : (
                      <EmotionAvatar emotionId={msg.emotion || 'idle'} size={34} />
                    )}
                  </div>
                  <div className="kimi-msg-bubble">
                    <div className="kimi-msg-meta">
                      <div className="jongjang-msg-sender-row">
                        <strong>{msg.role === 'user' ? 'ลูกพี่ (MIX-IMAGE)' : 'จ๋องแจ๋ง'}</strong>
                        {emo && (
                          <span className="jongjang-msg-emo-pill">
                            {emo.emoji} {emo.label}
                          </span>
                        )}
                      </div>
                      {msg.latencyMs && (
                        <span className="jongjang-msg-metrics">
                          {(msg.latencyMs / 1000).toFixed(1)}s • {msg.usage?.totalTokens || 0} tokens
                          {msg.usage ? ` (เข้า ${msg.usage.effectiveInputTokens ?? ((msg.usage.inputTokens || 0) + (msg.usage.cacheWriteInputTokens || 0))} / ออก ${msg.usage.outputTokens || 0})` : ''}
                          {msg.promptTier === 'quick' ? ' • ⚡ ตอบไว' : msg.promptTier === 'suno' ? ' • 🎵 Suno' : ''}
                        </span>
                      )}
                    </div>

                    {Array.isArray(msg.images) && msg.images.length > 0 && (
                      <div className="kimi-msg-images">
                        {msg.images.map((im, i) =>
                          im.dataUrl || im.vaultThumb || im.thumbUrl ? (
                            <img
                              key={i}
                              src={im.dataUrl || im.vaultThumb || im.thumbUrl}
                              alt={`Attached ${i + 1}`}
                              className="kimi-msg-thumb"
                            />
                          ) : (
                            <span key={i} className="kimi-stripped-img-tag">🖼️ ภาพในประวัติเดิม</span>
                          )
                        )}
                      </div>
                    )}

                    <div className="kimi-msg-text">{renderFormattedText(msg.text)}</div>

                    {msg.reasoning && (
                      <div className="kimi-reasoning-box">
                        <button
                          type="button"
                          className="kimi-reasoning-toggle"
                          onClick={() => toggleReasoning(msg.id)}
                        >
                          {openReasoningIds.has(msg.id)
                            ? '▾ ซ่อนวิธีคิดของจ๋องแจ๋ง (Reasoning)'
                            : '▸ ดูวิธีคิดของจ๋องแจ๋ง (Reasoning)'}
                        </button>
                        {openReasoningIds.has(msg.id) && (
                          <pre className="kimi-reasoning-content">{msg.reasoning}</pre>
                        )}
                      </div>
                    )}

                    {msg.extractedPrompt && (
                      <div className="kimi-extracted-card">
                        <div className="kimi-extracted-header">
                          <div>
                            <span className="kimi-ext-eyebrow">
                              {isSoundPrompt
                                ? '🎵 แพ็กเพลง Suno v6 พร้อมบันทึกลงคลัง'
                                : '✨ โครงสร้างพรอมต์พร้อมนำเข้าคลัง'}
                            </span>
                            <h4>{msg.extractedPrompt.title || 'พรอมต์จากจ๋องแจ๋ง AI'}</h4>
                          </div>
                          <div className="kimi-ext-badges">
                            <span className="kimi-ext-pill">
                              {categoryLabelMap.get(msg.extractedPrompt.category) || msg.extractedPrompt.category}
                            </span>
                            {msg.extractedPrompt.tool && (
                              <span className="kimi-ext-pill">{msg.extractedPrompt.tool}</span>
                            )}
                            {msg.extractedPrompt.aspectRatio && (
                              <span className="kimi-ext-pill">{msg.extractedPrompt.aspectRatio}</span>
                            )}
                          </div>
                        </div>

                        <div className="kimi-ext-block">
                          <div className="kimi-ext-block-head">
                            <strong>{isSoundPrompt ? 'Style Prompt & Lyrics (Suno v6)' : 'Positive Prompt'}</strong>
                            <button
                              type="button"
                              className="kimi-mini-copy"
                              onClick={() => handleCopyValue(`${msg.id}-pos`, msg.extractedPrompt.promptText)}
                            >
                              {copiedFieldKey === `${msg.id}-pos` ? '✓ คัดลอกแล้ว' : 'คัดลอก'}
                            </button>
                          </div>
                          <p style={{ whiteSpace: 'pre-wrap' }}>{msg.extractedPrompt.promptText}</p>
                        </div>

                        {msg.extractedPrompt.negativePrompt && (
                          <div className="kimi-ext-block">
                            <div className="kimi-ext-block-head">
                              <strong>{isSoundPrompt ? 'Exclude Styles (คำนามโดด)' : 'Negative Prompt'}</strong>
                              <button
                                type="button"
                                className="kimi-mini-copy"
                                onClick={() =>
                                  handleCopyValue(`${msg.id}-neg`, msg.extractedPrompt.negativePrompt)
                                }
                              >
                                {copiedFieldKey === `${msg.id}-neg` ? '✓ คัดลอกแล้ว' : 'คัดลอก'}
                              </button>
                            </div>
                            <p>{msg.extractedPrompt.negativePrompt}</p>
                          </div>
                        )}

                        {msg.extractedPrompt.tags?.length > 0 && (
                          <div className="kimi-ext-tags">
                            {msg.extractedPrompt.tags.map((t) => (
                              <span key={t} className="tag-pill">#{t}</span>
                            ))}
                          </div>
                        )}

                        {msg.extractedPrompt.notes && (
                          <p className="kimi-ext-notes">📝 {msg.extractedPrompt.notes}</p>
                        )}

                        <div className="kimi-ext-actions">
                          <button
                            type="button"
                            className="primary-button"
                            onClick={() => handleQuickSave(msg, idx)}
                            disabled={savingId === msg.id}
                          >
                            <ThreeDIcon name="58_state-success" size={18} />
                            <span>{savingId === msg.id ? 'กำลังบันทึก...' : 'บันทึกเข้าคลังพรอมต์ทันที'}</span>
                          </button>
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => handleOpenInEditor(msg, idx)}
                          >
                            <ThreeDIcon name="19_action-edit-prompt" size={18} />
                            <span>เปิดแก้ไขในฟอร์มก่อนบันทึก</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              )
            })}

            {sending && (
              <div className="kimi-msg-row is-assistant is-loading">
                <div className="kimi-msg-avatar">
                  <EmotionAvatar emotionId="thinking" size={34} />
                </div>
                <div className="kimi-msg-bubble">
                  <div className="kimi-typing-indicator">
                    <span />
                    <span />
                    <span />
                    <p>จ๋องแจ๋งกำลังวิเคราะห์ตาม SOP และจัดเตรียมคำตอบที่ดีที่สุด...</p>
                  </div>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>
        )}
      </div>

      {/* 6. Multimodal Composer Card */}
      <div
        className={`kimi-composer-card ${isDragOver ? 'is-drag-over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setIsDragOver(true)
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setIsDragOver(false)
          handleAttachFiles(e.dataTransfer.files)
        }}
        onPaste={handlePaste}
      >
        <div className="kimi-quick-chips-row">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q.id}
              type="button"
              className="kimi-quick-chip"
              onClick={() => {
                if (attachedImages.length > 0 || q.mode === 'chat' || q.mode === 'suno') {
                  if (q.mode === 'suno') {
                    setDraftText((prev) =>
                      prev.trim() ? prev : `${q.text}\n\n[หัวข้อ/อารมณ์เพลงที่ต้องการ]: `
                    )
                    flash?.('ใส่แม่แบบคำสั่ง Suno v6 แล้ว พิมพ์โจทย์เพลงต่อท้ายแล้วกดส่งได้เลยครับ')
                  } else {
                    handleSend(q.text, q.mode)
                  }
                } else {
                  setDraftText(q.text)
                  flash?.('ใส่คำสั่งตัวอย่างแล้ว กรุณาแนบรูปหรือพิมพ์ปรับแก้ได้เลยครับ')
                }
              }}
            >
              {q.label}
            </button>
          ))}
        </div>

        {attachedImages.length > 0 && (
          <div className="kimi-attached-preview-strip">
            {attachedImages.map((im) => (
              <div key={im.id} className="kimi-attached-item">
                <img src={im.dataUrl} alt={im.name} />
                <button
                  type="button"
                  className="kimi-remove-attach"
                  onClick={() => setAttachedImages((curr) => curr.filter((x) => x.id !== im.id))}
                  aria-label="ลบรูปที่แนบ"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="kimi-input-row">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => handleAttachFiles(e.target.files)}
          />

          <button
            type="button"
            className="kimi-attach-btn"
            onClick={() => fileInputRef.current?.click()}
            title="แนบรูปภาพ (รองรับลากวาง หรือ Ctrl+V)"
            aria-label="แนบรูปภาพ"
          >
            <ThreeDIcon name="36_workspace-image" size={24} />
          </button>

          <textarea
            className="kimi-chat-input"
            rows={2}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSend()
              }
            }}
            placeholder="ลากรูป / Ctrl+V วางรูป หรือสั่งงานจ๋องแจ๋ง (แกะพรอมต์, แต่งเพลง Suno v6, วางแผนงาน)..."
          />

          <button
            type="button"
            className="kimi-send-btn"
            onClick={() => handleSend()}
            disabled={sending || (!draftText.trim() && attachedImages.length === 0)}
          >
            <ThreeDIcon name="57_ai-magic" size={22} />
            <span>{sending ? 'กำลังคิด...' : 'ส่งให้จ๋องแจ๋ง'}</span>
          </button>
        </div>
      </div>
    </section>
  )
})

export { KimiVisionStudio as JongJangStudio }
