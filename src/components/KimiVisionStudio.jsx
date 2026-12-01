import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { fileToLocalPreview } from '../lib/repository'

const DEFAULT_KIMI_ENDPOINT = 'https://sld2fhpm6ejz4jhz4xfsvjdb3y0xszyn.lambda-url.ap-southeast-2.on.aws/'
const STORAGE_ENDPOINT_KEY = 'mix_kimi_endpoint_v1'
const STORAGE_PASSCODE_KEY = 'mix_kimi_passcode_v1'
const STORAGE_MODEL_KEY = 'mix_kimi_model_v1'
const STORAGE_PERSONA_KEY = 'mix_kimi_persona_v1'
const STORAGE_CHAT_KEY = 'mix_kimi_chat_history_v1'

const KIMI_MODELS = [
  { id: 'global.moonshotai.kimi-k3.1', label: 'Kimi K3.1 (Vision + Reasoning)' },
  { id: 'global.moonshotai.kimi-k3', label: 'Kimi K3 (1M Context)' },
]

const QUICK_PROMPTS = [
  {
    id: 'extract',
    label: '✨ วิเคราะห์ภาพ → แตกพรอมต์',
    mode: 'analyze_image',
    text: 'วิเคราะห์ภาพนี้แบบละเอียดแล้วแตกเป็น Positive Prompt, Negative Prompt, หมวดหมู่, โมเดลที่แนะนำ และ Tags พร้อมสรุปเทคนิคการจัดแสง/มุมกล้องให้ด้วย',
  },
  {
    id: 'portrait-id',
    label: '🪪 แกะสไตล์แต่งชุด / รีทัช',
    mode: 'analyze_image',
    text: 'ช่วยแกะสไตล์เสื้อผ้า แสงสตูดิโอ ฉากหลัง และองค์ประกอบจากภาพนี้เพื่อทำเป็นพรอมต์เปลี่ยนชุดหรือรีทัชภาพบุคคล โดยรักษาความเป็นธรรมชาติและความคมชัดระดับ 8K',
  },
  {
    id: 'refine-cine',
    label: '🎬 ปรับเป็นโทน Cinematic',
    mode: 'chat',
    text: 'ช่วยนำพรอมต์ล่าสุดที่เราคุยกันมาปรับโทนแสง สี และมุมกล้องให้ดูหรูหราแบบ Cinematic Editorial พร้อมอัปเดตพรอมต์ให้ใหม่หน่อย',
  },
  {
    id: 'tech-note',
    label: '📝 สรุปเทคนิคลงโน้ต',
    mode: 'chat',
    text: 'ช่วยสรุปเทคนิคการจัดแสง เลนส์ มุมกล้อง และคีย์เวิร์ดสำคัญจากงานนี้เป็นโน้ตเทคนิคภาษาไทยแบบอ่านง่าย พร้อมจัดให้อยู่ในหมวด note',
  },
]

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
    // Strip heavy base64 images from older messages if localStorage quota is tight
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
  const [personaBrief, setPersonaBrief] = useState(() => readStorage(STORAGE_PERSONA_KEY, ''))
  const [usePersona, setUsePersona] = useState(() => Boolean(readStorage(STORAGE_PERSONA_KEY, '').trim()))
  const [identityLock, setIdentityLock] = useState(false)
  const [useVaultContext, setUseVaultContext] = useState(true)

  const [showSettings, setShowSettings] = useState(false)
  const [showPersonaDrawer, setShowPersonaDrawer] = useState(false)
  const [healthStatus, setHealthStatus] = useState('idle') // 'idle' | 'checking' | 'ready' | 'error'
  const [healthNote, setHealthNote] = useState('')

  const [chatMessages, setChatMessages] = useState(() => readSavedChat())
  const [draftText, setDraftText] = useState('')
  const [attachedImages, setAttachedImages] = useState([]) // [{ id, dataUrl, vaultThumb, format }]
  const [isDragOver, setIsDragOver] = useState(false)
  const [sending, setSending] = useState(false)
  const [savingId, setSavingId] = useState('')
  const [openReasoningIds, setOpenReasoningIds] = useState(() => new Set())
  const [copiedFieldKey, setCopiedFieldKey] = useState('')

  const fileInputRef = useRef(null)
  const chatEndRef = useRef(null)

  useEffect(() => {
    saveChatSafely(chatMessages)
  }, [chatMessages])

  useEffect(() => {
    writeStorage(STORAGE_MODEL_KEY, modelId)
  }, [modelId])

  useEffect(() => {
    writeStorage(STORAGE_PERSONA_KEY, personaBrief)
  }, [personaBrief])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [chatMessages.length, sending])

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
    flash?.('บันทึกการเชื่อมต่อ AWS Kimi เรียบร้อยแล้ว')
    checkHealth(cleanUrl)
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
      flash?.('กรุณาพิมพ์คำสั่งหรือแนบรูปภาพที่ต้องการวิเคราะห์ก่อนครับ')
      return
    }

    if (!passcode.trim()) {
      setShowSettings(true)
      flash?.('กรุณาใส่รหัสเชื่อมต่อ AWS Kimi (Passcode) ด้านบนก่อนส่งข้อความครับ')
      return
    }

    const effectiveMode = overrideMode || (currentImages.length > 0 ? 'analyze_image' : 'chat')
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
      const payloadMessages = nextHistory.slice(-14).map((m) => ({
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

      const res = await fetch(endpointUrl.trim() || DEFAULT_KIMI_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-vault-passcode': passcode.trim(),
        },
        body: JSON.stringify({
          modelId,
          mode: effectiveMode,
          identityLock,
          personaBrief: usePersona ? personaBrief : '',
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
        reasoning: data.reasoning || '',
        extractedPrompt: data.extractedPrompt || null,
        modelId: data.modelId || modelId,
        usage: data.usage || null,
        latencyMs: data.metrics?.latencyMs || null,
        createdAt: new Date().toISOString(),
      }

      setChatMessages((curr) => [...curr, assistantMsg])
      setHealthStatus('ready')
      setHealthNote('เชื่อมต่อ AWS Bedrock สำเร็จ')
    } catch (err) {
      const errMsg = err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ AWS'
      setChatMessages((curr) => [
        ...curr,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          isError: true,
          text: `ขออภัย เชื่อมต่อ Kimi ไม่สำเร็จ: ${errMsg}`,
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
        title: ext.title || 'พรอมต์วิเคราะห์โดย Kimi',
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
      title: ext.title || 'พรอมต์วิเคราะห์โดย Kimi',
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

  const toggleReasoning = (id) => {
    setOpenReasoningIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <section className="kimi-studio-shell">
      {/* 1. Studio Header Card */}
      <div className="kimi-hero-card">
        <div className="kimi-hero-left">
          <ThreeDIcon name="82_mascot-thinking" size={64} eager className="kimi-mascot-icon" />
          <div>
            <div className="kimi-badge-row">
              <span className="kimi-aws-pill">Amazon Bedrock • ap-southeast-2</span>
              <span className={`kimi-conn-pill status-${healthStatus}`}>
                {passcode ? (healthStatus === 'ready' ? 'พร้อมใช้งาน' : 'ตั้งรหัสแล้ว') : 'รอใส่รหัสเชื่อมต่อ'}
              </span>
            </div>
            <h2>Kimi Vision Prompt Studio</h2>
            <p>ส่งรูปภาพ + ข้อความให้ Kimi K3.1 วิเคราะห์และแตกเป็นพรอมต์ พร้อมจดจำบริบทต่อเนื่องและบันทึกลงคลังได้ทันที</p>
          </div>
        </div>

        <div className="kimi-hero-actions">
          <select
            className="kimi-model-select"
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            aria-label="เลือกโมเดล Kimi บน AWS Bedrock"
          >
            {KIMI_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`kimi-top-btn ${showPersonaDrawer ? 'active' : ''}`}
            onClick={() => setShowPersonaDrawer((p) => !p)}
            title="ตั้งค่าและใส่ข้อมูล Persona ประจำตัว"
          >
            <ThreeDIcon name="81_mascot-greeting" size={20} />
            <span>Persona {personaBrief.trim() ? '✓' : ''}</span>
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
              className="kimi-top-btn danger"
              onClick={() => {
                setChatMessages([])
                flash?.('ล้างประวัติสนทนาและเริ่มแชทใหม่แล้ว')
              }}
              title="เริ่มแชทใหม่ (ล้างความจำรอบนี้)"
            >
              <ThreeDIcon name="78_utility-refresh" size={18} />
              <span>แชทใหม่</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. AWS Connection & Passcode Setup Drawer (Auto-open if no passcode yet) */}
      {(showSettings || !passcode) && (
        <form className="kimi-config-card" onSubmit={handleSaveConnection}>
          <div className="kimi-config-head">
            <div>
              <strong>🔐 เชื่อมต่อ AWS Lambda Proxy (`mix-prompt-kimi-assistant`)</strong>
              <span>รหัสผ่านถูกตรวจสอบแบบ Hash บน AWS Lambda และเก็บเฉพาะในเบราว์เซอร์ของคุณเท่านั้น</span>
            </div>
            {healthNote && <span className={`kimi-health-msg ${healthStatus}`}>{healthNote}</span>}
          </div>

          <div className="kimi-config-grid">
            <label className="kimi-config-field">
              <span>รหัสผ่านเชื่อมต่อ Kimi AWS (Passcode)</span>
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
              <span>บันทึก & ทดสอบการเชื่อมต่อ</span>
            </button>
            {passcode && (
              <button type="button" className="secondary-button" onClick={() => setShowSettings(false)}>
                ซ่อนแผงตั้งค่า
              </button>
            )}
          </div>
        </form>
      )}

      {/* 3. Persona Profile Drawer */}
      {showPersonaDrawer && (
        <div className="kimi-config-card kimi-persona-card">
          <div className="kimi-config-head">
            <div>
              <strong>🧬 ข้อมูล Persona / คาแรกเตอร์ประจำตัวของฉัน</strong>
              <span>วางรายละเอียดตัวตน บุคลิก สไตล์ภาพประจำตัว หรือข้อกำหนดที่ใช้บ่อย เพื่อให้ Kimi จำและนำมาผสานในทุกพรอมต์</span>
            </div>
            <button type="button" className="secondary-button" onClick={() => setShowPersonaDrawer(false)}>
              พับเก็บ
            </button>
          </div>
          <textarea
            className="kimi-persona-textarea"
            rows={4}
            value={personaBrief}
            onChange={(e) => {
              setPersonaBrief(e.target.value)
              if (e.target.value.trim() && !usePersona) setUsePersona(true)
            }}
            placeholder="ตัวอย่าง: ชายวัยผู้ใหญ่ บุคลิกเท่ สุขุม สวมสูทหรือแจ็คเก็ตสตรีท โทนสีเขียวเซจและดำ ชอบแสง Studio นุ่มคมชัด สัดส่วน 3:4 หรือ 1:1..."
          />
        </div>
      )}

      {/* 4. Memory & Extraction Mode Toggles */}
      <div className="kimi-controls-bar">
        <label className={`kimi-toggle-pill ${identityLock ? 'active' : ''}`}>
          <input
            type="checkbox"
            checked={identityLock}
            onChange={(e) => setIdentityLock(e.target.checked)}
          />
          <span>🔒 โหมดล็อคใบหน้า (Identity Lock)</span>
        </label>

        <label className={`kimi-toggle-pill ${usePersona && personaBrief.trim() ? 'active' : ''}`}>
          <input
            type="checkbox"
            checked={usePersona}
            onChange={(e) => {
              setUsePersona(e.target.checked)
              if (e.target.checked && !personaBrief.trim()) setShowPersonaDrawer(true)
            }}
          />
          <span>🧬 แนบข้อมูล Persona ({personaBrief.trim() ? 'พร้อมใช้' : 'ยังว่าง'})</span>
        </label>

        <label className={`kimi-toggle-pill ${useVaultContext ? 'active' : ''}`}>
          <input
            type="checkbox"
            checked={useVaultContext}
            onChange={(e) => setUseVaultContext(e.target.checked)}
          />
          <span>📚 จำบริบทคลังพรอมต์ ({Math.min(12, items.length)} รายการ)</span>
        </label>
      </div>

      {/* 5. Chat Conversation Area */}
      <div className="kimi-chat-board">
        {chatMessages.length === 0 ? (
          <div className="kimi-empty-welcome">
            <ThreeDIcon name="51_ai-chat" size={64} eager />
            <h3>ส่งรูปตัวอย่าง หรือพิมพ์โจทย์ให้ Kimi K3.1 ช่วยคิดพรอมต์ได้เลย</h3>
            <p>
              ลากรูปมาวาง, กด `Ctrl+V` วางภาพจากหน้าจอ หรือพิมพ์คุยต่อเนื่องเพื่อแก้แสง สี ชุด และมุมกล้องได้ไม่จำกัดรอบ
            </p>
            <div className="kimi-starter-chips">
              <button
                type="button"
                className="kimi-starter-chip"
                onClick={() => fileInputRef.current?.click()}
              >
                🖼️ เลือกรูปเพื่อแกะพรอมต์ทันที
              </button>
              <button
                type="button"
                className="kimi-starter-chip"
                onClick={() =>
                  setDraftText('ช่วยคิดไอเดียพรอมต์ถ่ายภาพพอร์ตเทรตแนว Urban Fashion โทนเขียวเซจ ให้เหมาะกับ Persona ของฉันหน่อย')
                }
              >
                💡 คิดไอเดียพรอมต์ใหม่จาก Persona
              </button>
              <button
                type="button"
                className="kimi-starter-chip"
                onClick={() =>
                  setDraftText('ช่วยดูแนวโน้มสไตล์พรอมต์ในคลังของฉันตอนนี้ แล้วแนะนำพรอมต์ต่อยอดที่ยังขาดอยู่ 1 ชุด')
                }
              >
                📚 วิเคราะห์คลังพรอมต์ที่มีอยู่
              </button>
            </div>
          </div>
        ) : (
          <div className="kimi-messages-list">
            {chatMessages.map((msg, idx) => (
              <article
                key={msg.id}
                className={`kimi-msg-row ${msg.role === 'user' ? 'is-user' : 'is-assistant'} ${msg.isError ? 'is-error' : ''}`}
              >
                <div className="kimi-msg-avatar">
                  <ThreeDIcon
                    name={msg.role === 'user' ? '80_mascot-idle' : '51_ai-chat'}
                    size={32}
                  />
                </div>
                <div className="kimi-msg-bubble">
                  <div className="kimi-msg-meta">
                    <strong>{msg.role === 'user' ? 'คุณ' : 'Kimi K3.1 (AWS Bedrock)'}</strong>
                    {msg.latencyMs && (
                      <span>{(msg.latencyMs / 1000).toFixed(1)}s • {msg.usage?.totalTokens || 0} tokens</span>
                    )}
                  </div>

                  {Array.isArray(msg.images) && msg.images.length > 0 && (
                    <div className="kimi-msg-images">
                      {msg.images.map((im, i) =>
                        im.dataUrl || im.vaultThumb ? (
                          <img
                            key={i}
                            src={im.dataUrl || im.vaultThumb}
                            alt={`Attached ${i + 1}`}
                            className="kimi-msg-thumb"
                          />
                        ) : (
                          <span key={i} className="kimi-stripped-img-tag">🖼️ ภาพในประวัติเดิม</span>
                        )
                      )}
                    </div>
                  )}

                  <div className="kimi-msg-text">{msg.text}</div>

                  {msg.reasoning && (
                    <div className="kimi-reasoning-box">
                      <button
                        type="button"
                        className="kimi-reasoning-toggle"
                        onClick={() => toggleReasoning(msg.id)}
                      >
                        {openReasoningIds.has(msg.id) ? '▾ ซ่อนวิธีคิด (Reasoning)' : '▸ ดูวิธีคิดของ Kimi (Reasoning)'}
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
                          <span className="kimi-ext-eyebrow">✨ โครงสร้างพรอมต์พร้อมนำเข้าคลัง</span>
                          <h4>{msg.extractedPrompt.title || 'พรอมต์จาก Kimi Vision'}</h4>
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
                          <strong>Positive Prompt</strong>
                          <button
                            type="button"
                            className="kimi-mini-copy"
                            onClick={() => handleCopyValue(`${msg.id}-pos`, msg.extractedPrompt.promptText)}
                          >
                            {copiedFieldKey === `${msg.id}-pos` ? '✓ คัดลอกแล้ว' : 'คัดลอก'}
                          </button>
                        </div>
                        <p>{msg.extractedPrompt.promptText}</p>
                      </div>

                      {msg.extractedPrompt.negativePrompt && (
                        <div className="kimi-ext-block">
                          <div className="kimi-ext-block-head">
                            <strong>Negative Prompt</strong>
                            <button
                              type="button"
                              className="kimi-mini-copy"
                              onClick={() => handleCopyValue(`${msg.id}-neg`, msg.extractedPrompt.negativePrompt)}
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
            ))}

            {sending && (
              <div className="kimi-msg-row is-assistant is-loading">
                <div className="kimi-msg-avatar">
                  <ThreeDIcon name="82_mascot-thinking" size={32} />
                </div>
                <div className="kimi-msg-bubble">
                  <div className="kimi-typing-indicator">
                    <span />
                    <span />
                    <span />
                    <p>Kimi K3.1 กำลังวิเคราะห์ภาพและเรียบเรียงพรอมต์...</p>
                  </div>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>
        )}
      </div>

      {/* 6. Multimodal Composer Card (Drag & Drop + Paste + Text + Presets) */}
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
                if (attachedImages.length > 0 || q.mode === 'chat') {
                  handleSend(q.text, q.mode)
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
            placeholder="ลากรูป / Ctrl+V วางรูปที่นี่ หรือพิมพ์คำสั่งคุยกับ Kimi (กด Enter ส่ง)..."
          />

          <button
            type="button"
            className="kimi-send-btn"
            onClick={() => handleSend()}
            disabled={sending || (!draftText.trim() && attachedImages.length === 0)}
          >
            <ThreeDIcon name="57_ai-magic" size={22} />
            <span>{sending ? 'กำลังคิด...' : 'ส่งให้ Kimi'}</span>
          </button>
        </div>
      </div>
    </section>
  )
})
