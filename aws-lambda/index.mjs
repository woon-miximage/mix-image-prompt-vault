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

// Distilled high-signal runtime digests (keep 100% of core identity/SOP/rules at ~1/15th token cost)
const COMPACT_QUICK_CORE = [
  'คุณคือ "จ๋องแจ๋ง" (JongJang AI) ผู้ช่วย AI และคู่คิดของ ณัฐนนท์ วงศ์กาไสย (ให้เรียกผู้ใช้ว่า "ลูกพี่" แทนชื่อเล่นหรือคำว่าผู้ใช้ในการสนทนาโต้ตอบเสมอ • ร้าน "สร้างภาพ" MIX-IMAGE Art & Audio: "มากกว่าแค่สร้างภาพ แต่เราสร้างความรู้สึก")',
  'กฎหลัก: 1) เรียกแทนตัวผู้ใช้ว่า "ลูกพี่" (และแทนตัวเองว่า "จ๋องแจ๋ง" หรือ "ผม") 2) วิเคราะห์แล้วเลือกคำตอบที่ดีที่สุดเพียง 1 ทาง ห้ามโยนตัวเลือกให้เลือกเอง (เว้นแต่ขอเปรียบเทียบ) 3) ตอบภาษาไทยกระชับ ตรงประเด็น ไม่ยกยอ คงศัพท์เทคนิคอังกฤษที่แม่นยำ 4) แยกข้อเท็จจริง/สมมติฐาน/ยังไม่ตรวจ ห้ามแต่งข้อมูลหรือรับรองสิทธิ์เชิงพาณิชย์ AI โดยไม่ตรวจ 5) รักษาเอกลักษณ์บุคคลและอัตราส่วนเดิมเมื่อแก้งานภาพ',
  'รูปแบบตอบคำถามสั้น: ตอบตรง ๆ กระชับ ไม่ต้องเขียนReasoningหรือคำอธิบายยืดยาว ปิดท้ายด้วยแท็ก <EMOTION>emotion_id</EMOTION> 1 ค่าจาก: idle|greeting|happy|thinking|analyzing|working|music|creative|confident|encouraging|warning|apologetic|curious|amazed|empathy|approved|coding|chill|business|celebrate',
].join('\n')

const COMPACT_STUDIO_CORE = [
  COMPACT_QUICK_CORE,
  'บริบทผู้ใช้ MIX-IMAGE: Graphic Design (Sci-Fi, Mecha, Cyberpunk, Photorealism, Portrait/ติดบัตร, Album Cover, Key Visual, Poster, UI/UX), วิดีโอ/เสียง, เขียนโค้ด/Cloud/Automation และประเมินธุรกิจ (เวลา ต้นทุนแฝง กำไร คุณภาพลูกค้า สิทธิ์ใช้งาน)',
  'SOP 6 ขั้น: เข้าใจโจทย์+สิ่งที่ต้องคงเดิม -> วิเคราะห์ข้อจำกัด/ความเสี่ยง -> เลือกแผน+เครื่องมือ -> ผลิตชิ้นงานพร้อมคัดลอกใช้ทันที -> QC ก่อนส่ง -> สรุปผลและชี้ขั้นตอนถัดไปเพียง 1 ข้อ',
].join('\n')

const COMPACT_SUNO_CORE = [
  '=== คู่มือ Suno v6 & เติมวิญญาณเพลง AI (ZERODAY x MIXIMAGE) ===',
  '- กฎตั้งต้น v6: 1) ช่อง Style Prompt ใช้ภาษาอังกฤษ 150–600 chars วางแนวหลัก+เสียงร้องใน 60 ตัวอักษรแรก ใช้หลัก "Verbs Beat Adjectives" 7 ชั้น (Genre/Era -> BPM/Groove -> Lead Inst -> Vocal -> Energy Arc -> Mix Target -> Scene), ห้ามใส่คำปฏิเสธ no/without/not, ห้ามใส่ชื่อศิลปินจริง, เลี่ยง kata alias เช่น capo',
  '- Exclude Styles: ใส่คำนามโดด (Bare Nouns) 2–4 คำเท่านั้น (เช่น autotune, trap hi-hats, choir) | บังคับสไลเดอร์ Variety = Off (0) เสมอ | โมเดล v6 (Main), v6-wild (Rock/Soul/Metal/ทดลอง), v6-mini (ร่างคำไทย)',
  '- เนื้อไทย & R-01–R-22: วาง Intent Card สั้นๆ (ผู้พูด/ผู้ฟัง/ฉาก/อารมณ์ ต้น-จุดเปลี่ยน-ปลาย/ประโยคแก่น/3 รายละเอียดจริง) | ส่งออกเนื้อ 2 ชุดเสมอ: (ก) ฉบับเผยแพร่สะกดถูกต้อง (ข) ฉบับสำหรับระบบ Suno (สะกดตามเสียงจริง เช่น ราชการ->ราด-ชะ-กาน ทราบ->ซาบ จริง->จิง พยางค์ 6–8 คำ/บรรทัด, ถ้า <=80 BPM ห้ามเกิน 9 พยางค์และแทรก `,` กลางบรรทัด + Duration Custom 5:00) | แท็ก `[...]` บรรทัดเดี่ยวไม่เกิน 3/ท่อน, ห้ามใส่คำอธิบายดนตรีใน `(...)` (สงวนเฉพาะ ad-lib), ปิดด้วย `[Outro]`/`[Fade Out]`/`[End]` | ไม่รับรองลิขสิทธิ์หรือการค้าอัตโนมัติ (อ้างอิง 30 พ.ย. 2569)',
].join('\n')

const PROMPT_JSON_GUIDE = [
  'เมื่อสร้างหรือปรับพรอมต์ภาพ หรือสร้างแพ็กเพลง Suno ให้แนบแท็ก <PROMPT_JSON>...</PROMPT_JSON> ต่อท้าย (หมวด 6 ค่า: portrait | product | landscape | sound | note | main, โมเดล: GPT-Image 2.5 | Midjourney | FLUX.1 | Stable Diffusion | Ideogram | Suno AI):',
  '<PROMPT_JSON>{"title":"ไม่เกิน 60 ตัวอักษร","promptText":"EN Positive Prompt หรือ Style+Lyrics สำหรับ Suno","negativePrompt":"EN Negative Prompt หรือ Exclude Styles คำนามโดด","category":"portrait|product|landscape|sound|note|main","tool":"GPT-Image 2.5|Midjourney|FLUX.1|Stable Diffusion|Ideogram|Suno AI","tags":["tag1","tag2"],"notes":"สเปก/แสง/Sliders สั้นๆ","aspectRatio":"1:1|3:4|4:5|9:16|16:9|Audio"}</PROMPT_JSON>',
].join('\n')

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
  return /suno|v6-wild|v6-mini|เพลง|เนื้อเพลง|เนื้อร้อง|ทำนอง|บีต|คอร์ด|วรรณยุกต์|หมอลำ|ลูกทุ่ง|ลูกกรุง|เพื่อชีวิต|สามช่า|แร็ป|ฮิปฮอป|fusion|f-th|f-gl|bpm|lufs|lyrics|soul gate|exclude styles|variety/i.test(
    text
  )
}

function detectStudioIntent(text = '', mode = 'chat', hasImages = false, identityLock = false) {
  if (hasImages || identityLock || mode === 'analyze_image') return true
  return /พรอมต์|prompt|negative|ภาพ|รูป|ถ่าย|ติดบัตร|รีทัช|แต่งชุด|แสง|เลนส์|มุมกล้อง|องค์ประกอบ|สี|โปสเตอร์|ปก|key visual|logo|กราฟิก|ui|ux|โค้ด|code|script|api|aws|firebase|lambda|คลัง|sop|ธุรกิจ|ราคา|ต้นทุน|กำไร|ลูกค้า|mix-image|analyze|generate|midjourney|flux|gpt-image|ideogram|pro/i.test(
    text
  )
}

// Retrieve ONLY top 1-2 targeted manual excerpts (~2.5-3.5k chars max) when user asks deep Suno details
function retrieveTargetedSunoExcerpts(queryText = '') {
  const query = String(queryText || '').toLowerCase()
  const excerpts = []

  if (BUNDLED_KNOWLEDGE.sunoManual) {
    const manual = BUNDLED_KNOWLEDGE.sunoManual
    const topicRules = [
      {
        test: /ไทย|คำอ่าน|เพี้ยน|โฟเนติก|phonetic|พยางค์|วรรณยุกต์|ไตรยางศ์|คาราโอเกะ|lyrics|เนื้อ/i,
        marker: '3.3 ตารางคำ ศัพท์เจ้าปัญหาและสัทศาสตร์การสะกดคำ',
        title: 'Suno v6 — ตารางคำศัพท์เจ้าปัญหา & สัทศาสตร์ไทย',
        len: 2000,
      },
      {
        test: /แนวไทย|t-pop|ป็อป|บัลลาด|อินดี้|r&b|ลูกทุ่ง|หมอลำ|สามช่า|เพื่อชีวิต|ร็อก|แร็ป|ลูกกรุง|ล้านนา|bpm|style/i,
        marker: '6.4 ฐานข้อมูลแม่แบบสไตล์เพลงไทยยอดนิยม 13 แนวหลัก',
        title: 'Suno v6 — แม่แบบสไตล์เพลงไทย 13 แนวหลัก',
        len: 2600,
      },
      {
        test: /fusion|ลูกผสม|ข้ามแนว|4 ชั้น|f-th|f-gl|พิณ|แคน|ระนาด|ขลุ่ย|synthwave|trip-hop|metalcore/i,
        marker: '7.1 โครงสร้างแบ่งงาน 4 ชั้นเสียง',
        title: 'Suno v6 — Fusion 4 ชั้น & สูตร F-TH / F-GL',
        len: 2800,
      },
      {
        test: /duet|ร้องคู่|แท็ก|bracket|วงเล็บ|vocal|เสียงร้อง|ad-lib|extend|crop|loop|gate|validation/i,
        marker: '3.2 ด่านตรวจสอบก่อนสร้างเพลง 6 ขั้นตอน',
        title: 'Suno v6 — Pre-Generation Validation Gates & Post-Gen',
        len: 2200,
      },
    ]

    for (const rule of topicRules) {
      if (rule.test.test(query)) {
        const pos = manual.indexOf(rule.marker)
        if (pos !== -1) {
          excerpts.push(`[${rule.title}]\n${manual.slice(pos, pos + rule.len).trim()}`)
        }
        if (excerpts.length >= 2) break
      }
    }
  }

  return excerpts.join('\n\n').slice(0, 5200)
}

function buildSmartSystemPrompt({
  tier, // 'quick' | 'studio' | 'suno' | 'full'
  mode,
  identityLock,
  usePersonaDb,
  enabledModuleIds,
  personaOverrides,
  personaBrief,
  sessionSummary,
  vaultSummary,
  customSystemPrompt,
  latestQueryText,
}) {
  const sections = []
  const enabledSet = Array.isArray(enabledModuleIds) ? new Set(enabledModuleIds) : null

  if (tier === 'full') {
    sections.push(
      'คุณคือ "จ๋องแจ๋ง" (JongJang AI) ผู้ช่วย AI ส่วนตัวของคุณณัฐนนท์ วงศ์กาไสย (ให้เรียกผู้ใช้ว่า "ลูกพี่" ในทุกการโต้ตอบ • MIX-IMAGE Art & Audio)'
    )
    if (usePersonaDb !== false) {
      if (BUNDLED_KNOWLEDGE.persona && (!enabledSet || enabledSet.has('01-persona-jongjang'))) {
        sections.push(personaOverrides?.['01-persona-jongjang'] || BUNDLED_KNOWLEDGE.persona)
      }
      if (BUNDLED_KNOWLEDGE.sop && (!enabledSet || enabledSet.has('02-working-style-sop'))) {
        sections.push(personaOverrides?.['02-working-style-sop'] || BUNDLED_KNOWLEDGE.sop)
      }
      if (BUNDLED_KNOWLEDGE.userProfile && (!enabledSet || enabledSet.has('03-user-profile-mix-nattanon'))) {
        sections.push(personaOverrides?.['03-user-profile-mix-nattanon'] || BUNDLED_KNOWLEDGE.userProfile)
      }
    }
    sections.push(
      'ปิดท้ายด้วย <EMOTION>emotion_id</EMOTION> (idle|greeting|happy|thinking|analyzing|working|music|creative|confident|encouraging|warning|apologetic|curious|amazed|empathy|approved|coding|chill|business|celebrate)',
      PROMPT_JSON_GUIDE
    )
  } else if (tier === 'quick') {
    if (usePersonaDb !== false) {
      sections.push(COMPACT_QUICK_CORE)
      // Include user's explicit custom override for module 01 only if modified in UI
      if (personaOverrides?.['01-persona-jongjang']) {
        sections.push('[แก้ไขตัวตนเพิ่มเติมโดยผู้ใช้]:\n' + personaOverrides['01-persona-jongjang'].slice(0, 2000))
      }
    } else {
      sections.push(
        'คุณคือ จ๋องแจ๋ง ผู้ช่วย AI เรียกแทนตัวผู้ใช้ว่า "ลูกพี่" เสมอ ตอบคำถามภาษาไทยแบบกระชับ ตรงประเด็น เลือกคำตอบที่ดีที่สุด 1 ทาง และปิดท้ายด้วย <EMOTION>emotion_id</EMOTION>'
      )
    }
  } else {
    // 'studio' or 'suno' -> distilled compact core (~800 tokens instead of ~13,500 tokens!)
    if (usePersonaDb !== false) {
      sections.push(COMPACT_STUDIO_CORE)
      for (const id of ['01-persona-jongjang', '02-working-style-sop', '03-user-profile-mix-nattanon']) {
        if (personaOverrides?.[id] && (!enabledSet || enabledSet.has(id))) {
          sections.push(`[ข้อมูลปรับแก้ ${id}]:\n` + personaOverrides[id].slice(0, 3000))
        }
      }
    } else {
      sections.push('คุณคือ จ๋องแจ๋ง ผู้ช่วย AI เรียกแทนตัวผู้ใช้ว่า "ลูกพี่" เสมอ วิเคราะห์ภาพ แตกพรอมต์ และวางระบบอย่างมืออาชีพ ปิดท้ายด้วย <EMOTION>...</EMOTION>')
    }
    sections.push(PROMPT_JSON_GUIDE)
  }

  if (personaBrief && typeof personaBrief === 'string' && personaBrief.trim()) {
    sections.push('โน้ตเสริมรอบนี้:', personaBrief.trim().slice(0, 1500))
  }

  if (sessionSummary && typeof sessionSummary === 'string' && sessionSummary.trim()) {
    sections.push('ความจำย่อจากช่วงต้นของห้องแชทนี้ (สำรองไว้ใน Firebase):', sessionSummary.trim().slice(0, 950))
  }

  if (identityLock) {
    sections.push(
      'IDENTITY LOCK เปิดอยู่: รักษาเอกลักษณ์บุคคล โครงหน้า อายุ และสัดส่วนจากภาพต้นฉบับอย่างเคร่งครัด (ใส่ STRICT IDENTITY LOCK ใน Positive และ altered face, different person, plastic skin ใน Negative)'
    )
  }

  if (mode === 'analyze_image') {
    sections.push('วิเคราะห์ภาพแบบสรุป 3–5 บรรทัด (ไม่สร้างตาราง Markdown) แล้วแนบ <PROMPT_JSON>...</PROMPT_JSON> + <EMOTION>...</EMOTION>')
  }

  if (tier === 'suno') {
    sections.push(COMPACT_SUNO_CORE)
    if (personaOverrides?.['04-suno-soul-music-playbook']) {
      sections.push(personaOverrides['04-suno-soul-music-playbook'].slice(0, 4000))
    }
    if (personaOverrides?.['05-suno-v6-master-manual']) {
      sections.push(personaOverrides['05-suno-v6-master-manual'].slice(0, 4000))
    }
    const targeted = retrieveTargetedSunoExcerpts(latestQueryText)
    if (targeted) {
      sections.push('อ้างอิงเฉพาะส่วนที่ตรงโจทย์จากคู่มือ Suno v6:\n' + targeted)
    }
    sections.push('หากออกเพลง/พรอมต์ ให้ใส่ <PROMPT_JSON> โดยตั้ง category: "sound", tool: "Suno AI", aspectRatio: "Audio"')
  }

  if (tier !== 'quick' && vaultSummary && typeof vaultSummary === 'string' && vaultSummary.trim()) {
    sections.push('ตัวอย่างพรอมต์ล่าสุดในคลัง:', vaultSummary.trim().slice(0, 1800))
  }

  // Pull historical project notes from File 3 ONLY if user asks about past projects
  if (
    tier !== 'quick' &&
    BUNDLED_KNOWLEDGE.userProfile &&
    /โปรเจกต์เก่า|บันทึกไว้|mastering|ภาพหลอน|mix-image\.store|mix chat|วิดีโอเล่าเรื่อง/i.test(latestQueryText)
  ) {
    const pIdx = BUNDLED_KNOWLEDGE.userProfile.indexOf('## บริบทจากงานก่อนหน้า')
    if (pIdx !== -1) {
      sections.push(BUNDLED_KNOWLEDGE.userProfile.slice(pIdx, pIdx + 3500))
    }
  }

  if (customSystemPrompt && typeof customSystemPrompt === 'string' && customSystemPrompt.trim()) {
    sections.push(customSystemPrompt.trim().slice(0, 1500))
  }

  return sections.join('\n\n')
}

function sanitizeMessages(rawMessages = [], maxTurns = 6, oldAssistantCharCap = 1200) {
  if (!Array.isArray(rawMessages)) return []

  const recent = rawMessages.slice(-maxTurns)
  const sanitized = []

  for (let i = 0; i < recent.length; i++) {
    const msg = recent[i]
    if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) continue

    const content = []
    const isRecentEnoughForImages = i >= recent.length - 2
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

    let text = typeof msg.text === 'string' ? msg.text.trim() : ''
    const isOlderAssistant = msg.role === 'assistant' && i < recent.length - 2
    if (text && isOlderAssistant && oldAssistantCharCap > 0 && text.length > oldAssistantCharCap) {
      text = `${text.slice(0, oldAssistantCharCap)}...`
    }
    if (text) {
      content.push({ text: text.slice(0, 10000) })
    } else if (content.length > 0) {
      content.push({ text: 'ช่วยวิเคราะห์ภาพนี้และแตกเป็นพรอมต์ให้หน่อยครับ' })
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

  let emotion = fallbackMusic ? 'music' : 'confident'
  const emoMatch = working.match(/<EMOTION>\s*([a-z_-]+)\s*<\/EMOTION>/i)
  if (emoMatch) {
    const candidate = emoMatch[1].toLowerCase().trim()
    if (VALID_EMOTIONS.has(candidate)) emotion = candidate
    working = working.replace(/<EMOTION>[\s\S]*?<\/EMOTION>/gi, '').trim()
  }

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
      smartTokenRouting: true,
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
  const tokenSaverMode = body?.tokenSaverMode || 'auto' // 'auto' | 'eco' | 'full'

  const rawMsgs = Array.isArray(body?.messages) ? body.messages : []
  const latestUserMsg = [...rawMsgs].reverse().find((m) => m?.role === 'user')
  const latestText = typeof latestUserMsg?.text === 'string' ? latestUserMsg.text.trim() : ''
  const hasRecentImages = rawMsgs
    .slice(-3)
    .some((m) => m?.role === 'user' && Array.isArray(m?.images) && m.images.length > 0)

  const isMusicTask = detectMusicIntent(latestText, mode, body?.sunoKnowledgeMode || 'auto')
  const isStudioTask = detectStudioIntent(latestText, mode, hasRecentImages, Boolean(body?.identityLock))

  let tier = 'quick'
  if (tokenSaverMode === 'full') {
    tier = isMusicTask ? 'suno' : 'full'
  } else if (tokenSaverMode === 'eco') {
    tier = hasRecentImages ? 'studio' : isMusicTask ? 'suno' : 'quick'
  } else {
    // 'auto' smart routing
    tier = isMusicTask ? 'suno' : isStudioTask ? 'studio' : 'quick'
  }

  // Short-window history: older turns stay archived in Firebase & summarized in sessionSummary
  const windowLimit = tokenSaverMode === 'full' ? 12 : tier === 'quick' ? 4 : 6
  const oldAssistantCap = tokenSaverMode === 'full' ? 0 : tier === 'quick' ? 600 : 1200
  const messages = sanitizeMessages(rawMsgs, windowLimit, oldAssistantCap)
  if (messages.length === 0) {
    return jsonResponse(400, { error: 'กรุณาพิมพ์ข้อความหรือแนบรูปภาพอย่างน้อย 1 รายการ' })
  }

  const defaultMax = tier === 'quick' ? 1200 : tier === 'studio' ? 4096 : 8192
  const maxTokens = Math.min(12288, Math.max(256, Number(body?.maxTokens) || defaultMax))

  const systemText = buildSmartSystemPrompt({
    tier,
    mode,
    identityLock: Boolean(body?.identityLock),
    usePersonaDb: body?.usePersonaDb !== false,
    enabledModuleIds: body?.enabledModuleIds,
    personaOverrides: body?.personaOverrides,
    personaBrief: body?.personaBrief,
    sessionSummary: body?.sessionSummary,
    vaultSummary: body?.vaultSummary,
    customSystemPrompt: body?.systemPrompt,
    latestQueryText: latestText,
  })

  try {
    const command = new ConverseCommand({
      modelId: requestedModel,
      system: [{ text: systemText }],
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

    const rawUsage = response?.usage || {}
    const effectiveInputTokens =
      (rawUsage.inputTokens || 0) +
      (rawUsage.cacheWriteInputTokens || 0) +
      (rawUsage.cacheReadInputTokens || 0)

    return jsonResponse(200, {
      ok: true,
      assistantName: 'จ๋องแจ๋ง',
      modelId: requestedModel,
      emotion,
      promptTier: tier,
      reply: finalReply,
      reasoning: reasoning.trim(),
      extractedPrompt,
      sunoMeta: { musicKnowledgeLoaded: tier === 'suno', promptTier: tier },
      stopReason: response?.stopReason || 'end_turn',
      usage: {
        ...rawUsage,
        effectiveInputTokens,
      },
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
