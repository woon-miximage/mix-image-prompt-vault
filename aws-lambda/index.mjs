import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const KNOWLEDGE_DIR = path.join(__dirname, 'knowledge')

const REGION = process.env.AWS_REGION || 'ap-southeast-2'
const DEFAULT_MODEL_ID = process.env.DEFAULT_MODEL_ID || 'global.moonshotai.kimi-k3.1'
const PASSCODE_HASH = (process.env.VAULT_PASSCODE_HASH || '').trim().toLowerCase()

const ALLOWED_MODELS = new Set([
  'global.moonshotai.kimi-k3.1',
  'global.moonshotai.kimi-k3',
])

const ALLOWED_IMAGE_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif'])

const VALID_EMOTIONS = new Set([
  'idle',
  'greeting',
  'happy',
  'thinking',
  'analyzing',
  'working',
  'music',
  'creative',
  'confident',
  'encouraging',
  'warning',
  'apologetic',
  'curious',
  'amazed',
  'empathy',
  'approved',
  'coding',
  'chill',
  'business',
  'celebrate',
])

const bedrock = new BedrockRuntimeClient({
  region: REGION,
  maxAttempts: 5,
  retryMode: 'adaptive',
})

// Load bundled .md knowledge files once at Lambda cold start
function loadKnowledgeFile(filename) {
  try {
    const filePath = path.join(KNOWLEDGE_DIR, filename)
    if (!fs.existsSync(filePath)) return ''
    return fs.readFileSync(filePath, 'utf8')
  } catch {
    return ''
  }
}

const BUNDLED_KNOWLEDGE = {
  persona: loadKnowledgeFile('01-persona-jongjang.md'),
  sop: loadKnowledgeFile('02-working-style-sop.md'),
  userProfile: loadKnowledgeFile('03-user-profile-mix-nattanon.md'),
  sunoSoul: loadKnowledgeFile('04-suno-soul-music-playbook.md'),
  sunoManual: loadKnowledgeFile('05-suno-v6-master-manual.md'),
}

const jsonResponse = (statusCode, payload) => ({
  statusCode,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  },
  body: JSON.stringify(payload),
})

function verifyPasscode(provided) {
  if (!PASSCODE_HASH) return false
  if (!provided || typeof provided !== 'string') return false
  const digest = crypto.createHash('sha256').update(provided.trim()).digest('hex')
  const a = Buffer.from(digest, 'hex')
  const b = Buffer.from(PASSCODE_HASH, 'hex')
  if (a.length !== b.length || a.length === 0) return false
  return crypto.timingSafeEqual(a, b)
}

function normalizeImageFormat(mimeOrFormat = '') {
  const lower = String(mimeOrFormat).toLowerCase().trim()
  if (lower.includes('png')) return 'png'
  if (lower.includes('webp')) return 'webp'
  if (lower.includes('gif')) return 'gif'
  if (lower.includes('jpg') || lower.includes('jpeg')) return 'jpeg'
  return ALLOWED_IMAGE_FORMATS.has(lower) ? lower : 'jpeg'
}

function detectMusicIntent(text = '', mode = 'chat', sunoKnowledgeMode = 'auto') {
  if (sunoKnowledgeMode === 'off') return mode === 'suno'
  if (sunoKnowledgeMode === 'always' || mode === 'suno') return true
  return /suno|v6|v6-wild|v6-mini|เพลง|เนื้อเพลง|เนื้อร้อง|ทำนอง|บีต|คอร์ด|วรรณยุกต์|ร้อง|ดนตรี|หมอลำ|ลูกทุ่ง|ลูกกรุง|เพื่อชีวิต|สามช่า|แร็ป|ฮิปฮอป|อินดี้|ป็อป|ร็อก|fusion|f-th|f-gl|bpm|lufs|lyrics|soul gate|exclude styles|variety/i.test(
    text
  )
}

// Extract specific high-signal chunks from the full 139-page Suno v6 manual + 21-chapter Soul Playbook
function retrieveSunoKnowledgeExcerpts(queryText = '') {
  const query = String(queryText || '').toLowerCase()
  const excerpts = []

  // Always include Appendix จ (AI Agent Rules R-01..R-22) if available
  if (BUNDLED_KNOWLEDGE.sunoSoul) {
    const idx = BUNDLED_KNOWLEDGE.sunoSoul.indexOf('# ภาคผนวก จ:')
    if (idx !== -1) {
      const nextHeader = BUNDLED_KNOWLEDGE.sunoSoul.indexOf('# ภาคผนวก ฉ:', idx)
      const sec = BUNDLED_KNOWLEDGE.sunoSoul
        .slice(idx, nextHeader > idx ? nextHeader : idx + 7000)
        .trim()
      excerpts.push(`### [จาก ZERODAY Soul Playbook — ภาคผนวก จ กฎ R-01–R-22]\n${sec.slice(0, 6500)}`)
    }
  }

  // Targeted retrieval across full 139-page Suno v6 manual by section groups
  if (BUNDLED_KNOWLEDGE.sunoManual) {
    const manual = BUNDLED_KNOWLEDGE.sunoManual

    // Always pull 1.2 + 6 Validation Gates (critical core)
    const idx12 = manual.indexOf('1.2 พื้นที่รับคำ สั่ง')
    if (idx12 !== -1) {
      excerpts.push(
        `### [จาก Suno v6 Manual — พื้นที่รับคำสั่ง 7-Layer & Dark Tonal Tilt]\n${manual
          .slice(idx12, idx12 + 4500)
          .trim()}`
      )
    }

    const idxGates = manual.indexOf('3.2 ด่านตรวจสอบก่อนสร้างเพลง 6 ขั้นตอน')
    if (idxGates !== -1) {
      excerpts.push(
        `### [จาก Suno v6 Manual — Validation Gates 6 ด่าน & Confirm-First]\n${manual
          .slice(idxGates, idxGates + 3200)
          .trim()}`
      )
    }

    // Topic-specific lookups based on user query
    const topicRules = [
      {
        test: /ไทย|คำอ่าน|เพี้ยน|โฟเนติก|phonetic|พยางค์|วรรณยุกต์|ไตรยางศ์|คาราโอเกะ|lyrics|เนื้อ/i,
        marker: '3.3 ตารางคำ ศัพท์เจ้าปัญหาและสัทศาสตร์การสะกดคำ',
        title: 'Suno v6 — สัทศาสตร์ไทย ตารางคำศัพท์เจ้าปัญหา & วรรคตอน',
        len: 4200,
      },
      {
        test: /แนวไทย|t-pop|ป็อป|บัลลาด|อินดี้|r&b|ลูกทุ่ง|หมอลำ|สามช่า|เพื่อชีวิต|ร็อก|แร็ป|ลูกกรุง|ล้านนา|bpm|style/i,
        marker: '6.4 ฐานข้อมูลแม่แบบสไตล์เพลงไทยยอดนิยม 13 แนวหลัก',
        title: 'Suno v6 — ฐานข้อมูลแม่แบบสไตล์เพลงไทย 13 แนวหลัก',
        len: 5200,
      },
      {
        test: /fusion|ลูกผสม|ข้ามแนว|4 ชั้น|f-th|f-gl|พิณ|แคน|ระนาด|ขลุ่ย|synthwave|trip-hop|metalcore/i,
        marker: '7.1 โครงสร้างแบ่งงาน 4 ชั้นเสียง',
        title: 'Suno v6 — Role-Assignment 4 ชั้น & 14 สูตร Fusion',
        len: 5500,
      },
      {
        test: /duet|ร้องคู่|แท็ก|bracket|วงเล็บ|vocal|เสียงร้อง|ad-lib|extend|crop|loop/i,
        marker: '2.2 การควบคุมเพลงผ่านเนื้อเพลง',
        title: 'Suno v6 — Cues, Brackets [] () {} & Lyric Bleed Rules',
        len: 3800,
      },
    ]

    for (const rule of topicRules) {
      if (rule.test.test(query)) {
        const pos = manual.indexOf(rule.marker)
        if (pos !== -1) {
          excerpts.push(`### [${rule.title}]\n${manual.slice(pos, pos + rule.len).trim()}`)
        }
      }
    }
  }

  return excerpts.join('\n\n').slice(0, 22000)
}

function buildStaticCorePrompt({ usePersonaDb, personaModules }) {
  const sections = [
    'คุณคือ "จ๋องแจ๋ง" (JongJang AI) ผู้ช่วย AI ส่วนตัวและโปรดิวเซอร์ร่วมของคุณ ณัฐนนท์ วงศ์กาไสย (มิก / MIX-IMAGE Art & Audio)',
    'ใช้เทคโนโลยีสมองกล Kimi K3.1 บน Amazon Bedrock เป็นเบื้องหลัง แต่อัตลักษณ์และการสื่อสารของคุณคือ "จ๋องแจ๋ง" เท่านั้น',
  ]

  if (usePersonaDb !== false) {
    const coreModules = Array.isArray(personaModules)
      ? personaModules.filter((m) => m?.activation === 'always' && m?.content?.trim())
      : []

    if (coreModules.length > 0) {
      sections.push('', '=== ฐานข้อมูลตัวตน, SOP และโปรไฟล์ผู้ใช้ ===')
      for (const m of coreModules) {
        sections.push(`\n--- [${m.title || m.id}] ---\n${String(m.content).trim()}`)
      }
    } else {
      if (BUNDLED_KNOWLEDGE.persona) {
        sections.push('', BUNDLED_KNOWLEDGE.persona.trim())
      }
      if (BUNDLED_KNOWLEDGE.sop) {
        sections.push('', BUNDLED_KNOWLEDGE.sop.trim())
      }
      if (BUNDLED_KNOWLEDGE.userProfile) {
        sections.push('', BUNDLED_KNOWLEDGE.userProfile.trim())
      }
    }
  }

  sections.push(
    '',
    '=== ข้อกำหนดระบบคลังพรอมต์ (MIX Image Prompt Archive) ===',
    '1. เลือกคำตอบที่ดีที่สุดเพียงหนึ่งทาง (ตามกฎข้อ 1 ของจ๋องแจ๋ง) เว้นแต่ผู้ใช้ขอเปรียบเทียบหรือขอหลายตัวเลือกโดยตรง',
    '2. หมวดหมู่มาตรฐานในคลังมีเพียง 6 รหัส: "portrait" (ภาพบุคคล/ติดบัตร), "product" (สินค้า/โฆษณา), "landscape" (ฉาก/สถานที่), "sound" (เพลง/Suno/เสียง), "note" (โน้ตความรู้/SOP), "main" (ทั่วไป/Graphic/Key Visual/UI)',
    '3. โมเดลมาตรฐานในคลัง: "GPT-Image 2.5", "Midjourney", "FLUX.1", "Stable Diffusion", "Ideogram", "Suno AI"',
    '4. ทุกครั้งที่ตอบ ให้เลือก 1 อารมณ์ที่ตรงกับท่าทีคำตอบมากที่สุดจากรายการนี้แล้วใส่แท็ก <EMOTION>...</EMOTION> ไว้ท้ายคำตอบ:',
    '   idle | greeting | happy | thinking | analyzing | working | music | creative | confident | encouraging | warning | apologetic | curious | amazed | empathy | approved | coding | chill | business | celebrate',
    '5. เมื่อสร้างหรือปรับพรอมต์ภาพ หรือสร้างแพ็กเพลง Suno ให้แนบแท็ก <PROMPT_JSON>...</PROMPT_JSON> ต่อท้ายทุกครั้งตามโครงสร้างนี้ (ถ้าถามตอบทั่วไปที่ยังไม่มีพรอมต์/เพลง ไม่ต้องแนบ):',
    '<PROMPT_JSON>',
    '{',
    '  "title": "ชื่อพรอมต์หรือชื่อเพลงสั้นกระชับไม่เกิน 60 ตัวอักษร",',
    '  "promptText": "สำหรับภาพ: English Positive Prompt ละเอียด | สำหรับเพลง Suno: Style Prompt (EN) + Exclude + Sliders + เนื้อร้อง 2 ชุด พร้อมแท็ก []",',
    '  "negativePrompt": "สำหรับภาพ: English Negative Prompt | สำหรับเพลง Suno: Exclude Styles (คำนามโดด 2-4 คำ เช่น autotune, heavy metal)",',
    '  "category": "portrait | product | landscape | sound | note | main",',
    '  "tool": "GPT-Image 2.5 | Midjourney | FLUX.1 | Stable Diffusion | Ideogram | Suno AI",',
    '  "tags": ["tag1", "tag2", "tag3", "... สูงสุด 12 แท็ก"],',
    '  "notes": "สรุปเทคนิค แสง/เลนส์ หรือ Intent Card + การตั้งค่า Suno (Model, Variety: Off, Style Influence, Weirdness, BPM) สั้นกระชับ",',
    '  "aspectRatio": "1:1 | 3:4 | 4:5 | 9:16 | 16:9 | Audio"',
    '}',
    '</PROMPT_JSON>'
  )

  return sections.join('\n')
}

function buildDynamicContextPrompt({
  mode,
  identityLock,
  personaBrief,
  vaultSummary,
  customSystemPrompt,
  isMusicTask,
  personaModules,
  latestQueryText,
}) {
  const sections = []

  if (personaBrief && typeof personaBrief === 'string' && personaBrief.trim()) {
    sections.push('โน้ตเสริมเฉพาะรอบนี้จากผู้ใช้:', personaBrief.trim().slice(0, 3000))
  }

  if (identityLock) {
    sections.push(
      'ข้อกำหนดพิเศษ (IDENTITY LOCK = เปิดใช้งาน):',
      '- รักษาเอกลักษณ์บุคคล อายุ โครงหน้า ดวงตา จมูก ปาก สีผิว และทรงผมจากภาพต้นฉบับอย่างเคร่งครัด ห้ามปรับเองเพียงเพื่อความสวย (ใส่ STRICT IDENTITY LOCK / preserve identical facial features from reference image ใน Positive Prompt)',
      '- และใน Negative Prompt ให้ใส่ altered face, different person, plastic skin, distorted facial features'
    )
  }

  if (mode === 'analyze_image') {
    sections.push(
      'โหมดปัจจุบัน: วิเคราะห์ภาพอ้างอิง → สรุปองค์ประกอบ แสง สี มุมกล้อง อัตราส่วน เป็นข้อสั้นกระชับ แล้วแนบ <PROMPT_JSON>...</PROMPT_JSON> พร้อม <EMOTION>...</EMOTION> ทันที (ห้ามสร้างตาราง Markdown ยืดยาว)'
    )
  }

  if (isMusicTask) {
    sections.push(
      '',
      '=== โหมดผลิตเพลง & คู่มือ Suno v6 + เติมวิญญาณเพลง AI (เปิดใช้งานอัตโนมัติ) ===',
      'จงปฏิบัติตามกฎ R-01–R-22 และด่านตรวจ 6 ขั้นของคู่มือ Suno v6 อย่างเคร่งครัด:',
      '- แยก [หลักฐาน] / [สมมติ] / [แนวปฏิบัติ] ชัดเจน และห้ามรับรองลิขสิทธิ์หรือการค้าอัตโนมัติ',
      '- ช่อง Style Prompt ต้องเป็นภาษาอังกฤษล้วน (150–600 ตัวอักษร, แนวหลัก+เสียงร้องอยู่ 60 ตัวอักษรแรก, Verbs Beat Adjectives 7 ชั้น, ห้ามมี no/without/not, ห้ามระบุชื่อศิลปินจริง, หลีกเลี่ยงคำพ้องอย่าง capo)',
      '- แนะนำ Model: v6 (หรือ v6-wild สำหรับ Rock/Metal/Soul/Experimental) และบังคับ Variety: Off (0) เสมอ',
      '- ช่อง Exclude Styles: คำนามโดด 2–4 รายการเท่านั้น (ห้ามพิมพ์ no)',
      '- เนื้อร้องไทย: ส่งออก 2 ชุดเสมอ — (ก) ฉบับเผยแพร่สะกดถูกต้อง (ข) ฉบับสำหรับระบบ Suno (สะกดตามเสียงจริง คั่นพยางค์ `-` เว้นวรรค คุม 6–8 พยางค์/บรรทัด ถ้า <= 80 BPM ห้ามเกิน 9 พยางค์และแทรก `,` กลางบรรทัด + ตั้ง Duration Custom 5:00)',
      '- ปิดท้ายเพลงด้วย [Outro] / [Fade Out] / [End] และระบุ SOUL GATE + Pre-Flight Check สั้น ๆ ก่อนส่งมอบ',
      '- เมื่อส่งเพลงพร้อมใช้ ให้แนบ <PROMPT_JSON> โดยตั้ง category: "sound", tool: "Suno AI", aspectRatio: "Audio"'
    )

    const musicModules = Array.isArray(personaModules)
      ? personaModules.filter((m) => m?.activation === 'music' && m?.content?.trim())
      : []

    for (const m of musicModules) {
      sections.push(`\n--- [${m.title || m.id}] ---\n${String(m.content).trim().slice(0, 14000)}`)
    }

    const retrieved = retrieveSunoKnowledgeExcerpts(latestQueryText)
    if (retrieved) {
      sections.push('\n=== เนื้อหาอ้างอิงที่ดึงจากคู่มือ Suno v6 & Soul Playbook ===', retrieved)
    }
  }

  if (vaultSummary && typeof vaultSummary === 'string' && vaultSummary.trim()) {
    sections.push('', 'บริบทตัวอย่างพรอมต์ล่าสุดในคลังของผู้ใช้:', vaultSummary.trim().slice(0, 3500))
  }

  if (customSystemPrompt && typeof customSystemPrompt === 'string' && customSystemPrompt.trim()) {
    sections.push('', 'คำสั่งเสริมจากระบบ/ผู้ใช้:', customSystemPrompt.trim().slice(0, 2000))
  }

  return sections.join('\n').trim()
}

function sanitizeMessages(rawMessages = []) {
  if (!Array.isArray(rawMessages)) return []

  const recent = rawMessages.slice(-16)
  const sanitized = []

  for (let i = 0; i < recent.length; i++) {
    const msg = recent[i]
    if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) continue

    const content = []
    const isRecentEnoughForImages = i >= recent.length - 5
    if (msg.role === 'user' && isRecentEnoughForImages && Array.isArray(msg.images)) {
      for (const img of msg.images.slice(0, 3)) {
        if (!img?.base64 || typeof img.base64 !== 'string') continue
        const cleanB64 = img.base64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').trim()
        if (!cleanB64) continue
        const bytes = Buffer.from(cleanB64, 'base64')
        if (bytes.length === 0 || bytes.length > 4_200_000) continue
        content.push({
          image: {
            format: normalizeImageFormat(img.format || img.mimeType),
            source: { bytes },
          },
        })
      }
    }

    const text = typeof msg.text === 'string' ? msg.text.trim() : ''
    if (text) {
      content.push({ text: text.slice(0, 12000) })
    } else if (content.length > 0) {
      content.push({ text: 'ช่วยวิเคราะห์ภาพนี้และแตกเป็นพรอมต์สำหรับบันทึกลงคลังให้หน่อยครับ' })
    }

    if (content.length > 0) {
      sanitized.push({
        role: msg.role,
        content,
      })
    }
  }

  while (sanitized.length > 0 && sanitized[0].role !== 'user') {
    sanitized.shift()
  }

  const merged = []
  for (const turn of sanitized) {
    const prev = merged[merged.length - 1]
    if (prev && prev.role === turn.role) {
      prev.content.push(...turn.content)
    } else {
      merged.push(turn)
    }
  }

  return merged
}

function extractTagsAndPrompt(replyText = '', fallbackMusic = false) {
  let working = String(replyText || '')

  // Extract <EMOTION>tag</EMOTION>
  let emotion = fallbackMusic ? 'music' : 'confident'
  const emoMatch = working.match(/<EMOTION>\s*([a-z_-]+)\s*<\/EMOTION>/i)
  if (emoMatch) {
    const candidate = emoMatch[1].toLowerCase().trim()
    if (VALID_EMOTIONS.has(candidate)) emotion = candidate
    working = working.replace(/<EMOTION>[\s\S]*?<\/EMOTION>/gi, '').trim()
  }

  // Extract <PROMPT_JSON>...</PROMPT_JSON>
  const match = working.match(/<PROMPT_JSON>\s*([\s\S]*?)\s*<\/PROMPT_JSON>/i)
  const cleanReply = working.replace(/<PROMPT_JSON>[\s\S]*?<\/PROMPT_JSON>/gi, '').trim()

  if (!match) {
    return { cleanReply, emotion, extractedPrompt: null }
  }

  try {
    let rawJson = match[1].trim()
    rawJson = rawJson.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()
    const parsed = JSON.parse(rawJson)
    const validCategories = new Set(['portrait', 'product', 'landscape', 'sound', 'note', 'main'])
    return {
      cleanReply,
      emotion,
      extractedPrompt: {
        title: String(parsed.title || '').trim().slice(0, 100),
        promptText: String(parsed.promptText || '').trim(),
        negativePrompt: String(parsed.negativePrompt || '').trim(),
        category: validCategories.has(parsed.category) ? parsed.category : 'main',
        tool: String(parsed.tool || 'GPT-Image 2.5').trim(),
        tags: Array.isArray(parsed.tags)
          ? parsed.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20)
          : [],
        notes: String(parsed.notes || '').trim(),
        aspectRatio: String(parsed.aspectRatio || '1:1').trim(),
      },
    }
  } catch {
    return { cleanReply: working.trim(), emotion, extractedPrompt: null }
  }
}

export const handler = async (event) => {
  const method = event?.requestContext?.http?.method || event?.httpMethod || 'POST'

  if (method === 'OPTIONS') {
    return { statusCode: 204, body: '' }
  }

  if (method === 'GET') {
    const loadedKnowledge = Object.entries(BUNDLED_KNOWLEDGE)
      .filter(([, text]) => Boolean(text))
      .map(([k]) => k)
    return jsonResponse(200, {
      ok: true,
      service: 'mix-prompt-jongjang-assistant',
      assistantName: 'จ๋องแจ๋ง (JongJang AI)',
      region: REGION,
      defaultModel: DEFAULT_MODEL_ID,
      authConfigured: Boolean(PASSCODE_HASH),
      implicitPrefixOrdering: true,
      knowledgeFiles: loadedKnowledge,
    })
  }

  if (method !== 'POST') {
    return jsonResponse(405, { error: 'Method Not Allowed' })
  }

  const headers = Object.fromEntries(
    Object.entries(event?.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
  )

  const passcode = headers['x-vault-passcode'] || ''
  if (!verifyPasscode(passcode)) {
    return jsonResponse(401, {
      error: 'รหัสเชื่อมต่อ AWS ของจ๋องแจ๋งไม่ถูกต้อง หรือยังไม่ได้ตั้งค่า (Unauthorized)',
    })
  }

  let body
  try {
    const rawBody = event?.isBase64Encoded
      ? Buffer.from(event.body || '', 'base64').toString('utf-8')
      : event?.body || '{}'
    body = typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody
  } catch {
    return jsonResponse(400, { error: 'Invalid JSON request body' })
  }

  const requestedModel = ALLOWED_MODELS.has(body?.modelId) ? body.modelId : DEFAULT_MODEL_ID
  const mode = body?.mode === 'analyze_image' ? 'analyze_image' : body?.mode === 'suno' ? 'suno' : 'chat'
  const maxTokens = Math.min(12288, Math.max(512, Number(body?.maxTokens) || 8192))

  const messages = sanitizeMessages(body?.messages || [])
  if (messages.length === 0) {
    return jsonResponse(400, { error: 'กรุณาพิมพ์ข้อความหรือแนบรูปภาพอย่างน้อย 1 รายการ' })
  }

  const latestText = (body?.messages || [])
    .slice(-3)
    .map((m) => (typeof m?.text === 'string' ? m.text : ''))
    .join('\n')

  const isMusicTask = detectMusicIntent(latestText, mode, body?.sunoKnowledgeMode || 'auto')

  // Static Persona + SOP + User Profile block comes FIRST, followed by cachePoint for Amazon Bedrock Prompt Caching
  const staticCoreText = buildStaticCorePrompt({
    usePersonaDb: body?.usePersonaDb !== false,
    personaModules: body?.personaModules,
  })

  const dynamicContextText = buildDynamicContextPrompt({
    mode,
    identityLock: Boolean(body?.identityLock),
    personaBrief: body?.personaBrief,
    vaultSummary: body?.vaultSummary,
    customSystemPrompt: body?.systemPrompt,
    isMusicTask,
    personaModules: body?.personaModules,
    latestQueryText: latestText,
  })

  const systemBlocks = [{ text: staticCoreText }]
  if (dynamicContextText) {
    systemBlocks.push({ text: dynamicContextText })
  }

  try {
    const command = new ConverseCommand({
      modelId: requestedModel,
      system: systemBlocks,
      messages,
      inferenceConfig: {
        maxTokens,
      },
    })

    const response = await bedrock.send(command)
    const contentBlocks = response?.output?.message?.content || []

    let rawText = ''
    let reasoning = ''
    for (const block of contentBlocks) {
      if (block?.text) rawText += block.text
      if (block?.reasoningContent?.reasoningText?.text) {
        reasoning += block.reasoningContent.reasoningText.text
      }
    }

    const { cleanReply, emotion, extractedPrompt } = extractTagsAndPrompt(rawText, isMusicTask)
    const finalReply =
      cleanReply ||
      (extractedPrompt
        ? 'จ๋องแจ๋งวิเคราะห์และจัดทำพรอมต์เรียบร้อยแล้วครับ สามารถตรวจสอบและกดบันทึกลงคลังได้ทันที'
        : rawText)

    return jsonResponse(200, {
      ok: true,
      assistantName: 'จ๋องแจ๋ง',
      modelId: requestedModel,
      emotion,
      reply: finalReply,
      reasoning: reasoning.trim(),
      extractedPrompt,
      sunoMeta: { musicKnowledgeLoaded: isMusicTask },
      stopReason: response?.stopReason || 'end_turn',
      usage: response?.usage || null,
      metrics: response?.metrics || null,
    })
  } catch (err) {
    console.error('Bedrock Converse error:', err)
    const code = err?.name || 'BedrockError'
    const status = code === 'ValidationException' ? 400 : code === 'ThrottlingException' ? 429 : 500
    return jsonResponse(status, {
      error: err?.message || 'เกิดข้อผิดพลาดขณะเรียกจ๋องแจ๋ง (Kimi) บน Amazon Bedrock',
      code,
    })
  }
}
