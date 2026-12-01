import crypto from 'node:crypto'
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'

const REGION = process.env.AWS_REGION || 'ap-southeast-2'
const DEFAULT_MODEL_ID = process.env.DEFAULT_MODEL_ID || 'global.moonshotai.kimi-k3.1'
const PASSCODE_HASH = (process.env.VAULT_PASSCODE_HASH || '').trim().toLowerCase()

const ALLOWED_MODELS = new Set([
  'global.moonshotai.kimi-k3.1',
  'global.moonshotai.kimi-k3',
])

const ALLOWED_IMAGE_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif'])

const bedrock = new BedrockRuntimeClient({
  region: REGION,
  maxAttempts: 5,
  retryMode: 'adaptive',
})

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

function buildSystemPrompt({ customSystemPrompt, mode, identityLock, personaBrief, vaultSummary }) {
  const sections = [
    'คุณคือ "Kimi Vision Studio" ผู้ช่วยอัจฉริยะประจำคลังพรอมต์ส่วนตัว MIX Image Prompt Archive',
    'หน้าที่ของคุณคือวิเคราะห์รูปภาพอย่างละเอียด พูดคุยจดจำบริบทต่อเนื่อง และแตกหรือปรับปรุงพรอมต์สำหรับสร้างภาพ/วิดีโอ/เสียง AI อย่างมืออาชีพ',
    '',
    'หมวดหมู่มาตรฐานในคลังมีเพียง 6 รหัสนี้เท่านั้น (ต้องเลือก 1 รหัสที่ตรงที่สุด):',
    '- "portrait": ภาพบุคคล, แฟชั่น, ภาพติดบัตร, ตัวละคร',
    '- "product": สินค้า, โฆษณา, โปสเตอร์สินค้า, Packaging',
    '- "landscape": ฉาก, สถานที่, สถาปัตยกรรม, ภูมิทัศน์, สภาพแวดล้อม',
    '- "sound": งานเสียง, เพลง, Suno AI, เนื้อร้อง, ดนตรี',
    '- "note": โน้ตเทคนิค, โครงสร้างคำสั่ง, บันทึกความรู้',
    '- "main": ทั่วไป (งานศิลปะ, UI/กราฟิก หรืออื่น ๆ)',
    '',
    'โมเดลเป้าหมายยอดนิยมในคลัง (เลือก 1 ชื่อ): "GPT-Image 2.5", "Midjourney", "FLUX.1", "Stable Diffusion", "Ideogram", "Suno AI"',
  ]

  if (personaBrief && typeof personaBrief === 'string' && personaBrief.trim()) {
    sections.push('', 'ข้อมูล Persona / ตัวตนอ้างอิงของผู้ใช้ (นำมาใช้ออกแบบ/ล็อคคาแรกเตอร์เมื่อเกี่ยวข้อง):', personaBrief.trim().slice(0, 4000))
  }

  if (vaultSummary && typeof vaultSummary === 'string' && vaultSummary.trim()) {
    sections.push('', 'บริบทตัวอย่างพรอมต์ที่มีอยู่ในคลังของผู้ใช้:', vaultSummary.trim().slice(0, 4000))
  }

  if (identityLock) {
    sections.push(
      '',
      'ข้อกำหนดพิเศษ (IDENTITY LOCK = เปิดใช้งาน):',
      '- ให้เน้นรักษาเอกลักษณ์ใบหน้า โครงหน้า ดวงตา จมูก ปาก สีผิว และทรงผมจากภาพอ้างอิง (ใส่คำว่า STRICT IDENTITY LOCK / preserve identical facial features from reference image ใน Positive Prompt เมื่อมีบุคคลในภาพ)',
      '- และใน Negative Prompt ให้กันหน้าตาเพี้ยน (altered face, different person, generic face)'
    )
  }

  sections.push(
    '',
    'รูปแบบการตอบกลับ (สำคัญมาก — ห้ามเขียนยืดยาวเกินไปและห้ามสร้างตาราง Markdown):',
    '1. สรุปวิเคราะห์องค์ประกอบของภาพ (มุมกล้อง, แสง, สี, ท่าทาง/ชุด, ฉาก, อารมณ์, สัดส่วน) เป็นข้อสั้น ๆ 3–5 บรรทัด ภาษาไทยที่อ่านง่าย (ไม่ต้องสร้างตาราง `|...|` เพื่อประหยัด Token)',
    mode === 'analyze_image'
      ? '2. ต่อท้ายด้วย JSON สำหรับนำเข้าคลังพรอมต์ในแท็ก <PROMPT_JSON>...</PROMPT_JSON> ทันทีทุกครั้งโดยไม่ขาดตก'
      : '2. หากมีการสร้างพรอมต์ใหม่ หรือแก้ไข/ปรับจูนพรอมต์จากบริบทที่คุยค้างไว้ ให้แนบ JSON ในแท็ก <PROMPT_JSON>...</PROMPT_JSON> ต่อท้ายทุกครั้ง (หากเป็นการถาม-ตอบทั่วไปที่ยังไม่เกี่ยวกับตัวพรอมต์ ไม่ต้องแนบ JSON)',
    '',
    'โครงสร้าง JSON (ต้องครอบด้วยแท็ก <PROMPT_JSON>...</PROMPT_JSON> และเขียนครบทุกคีย์):',
    '<PROMPT_JSON>',
    '{',
    '  "title": "ชื่อพรอมต์ภาษาไทยสั้นกระชับ ไม่เกิน 60 ตัวอักษร",',
    '  "promptText": "English Positive Prompt แบบละเอียด ครบมุมกล้อง แสง วัสดุ สี สไตล์ และสัดส่วน",',
    '  "negativePrompt": "English Negative Prompt สำหรับกันภาพเพี้ยน/มุมผิด/คุณภาพต่ำ",',
    '  "category": "portrait | product | landscape | sound | note | main",',
    '  "tool": "GPT-Image 2.5 | Midjourney | FLUX.1 | Stable Diffusion | Ideogram | Suno AI",',
    '  "tags": ["tag1", "tag2", "tag3", "... สูงสุด 12 แท็ก"],',
    '  "notes": "สรุปแนวทางใช้งาน จุดเด่นแสง/เลนส์/องค์ประกอบเป็นภาษาไทย 1-2 ประโยค",',
    '  "aspectRatio": "1:1 | 3:4 | 4:5 | 9:16 | 16:9"',
    '}',
    '</PROMPT_JSON>'
  )

  if (customSystemPrompt && typeof customSystemPrompt === 'string' && customSystemPrompt.trim()) {
    sections.push('', 'คำสั่งเสริมจากผู้ใช้:', customSystemPrompt.trim().slice(0, 2000))
  }

  return sections.join('\n')
}

function sanitizeMessages(rawMessages = []) {
  if (!Array.isArray(rawMessages)) return []

  // Preserve recent 16 turns; strip images from older turns if payload gets heavy
  const recent = rawMessages.slice(-16)
  const sanitized = []

  for (let i = 0; i < recent.length; i++) {
    const msg = recent[i]
    if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) continue

    const content = []

    // Only allow images on user messages, and keep images on the newest 3 user turns to stay comfortably under 6MB Lambda/Bedrock limits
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

  // Bedrock Converse requires conversation to start with a 'user' turn and alternate cleanly
  while (sanitized.length > 0 && sanitized[0].role !== 'user') {
    sanitized.shift()
  }

  // Merge consecutive same-role messages just in case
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

function extractStructuredPrompt(replyText = '') {
  const match = replyText.match(/<PROMPT_JSON>\s*([\s\S]*?)\s*<\/PROMPT_JSON>/i)
  const cleanReply = replyText.replace(/<PROMPT_JSON>[\s\S]*?<\/PROMPT_JSON>/gi, '').trim()

  if (!match) {
    return { cleanReply, extractedPrompt: null }
  }

  try {
    let rawJson = match[1].trim()
    rawJson = rawJson.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()
    const parsed = JSON.parse(rawJson)
    const validCategories = new Set(['portrait', 'product', 'landscape', 'sound', 'note', 'main'])
    return {
      cleanReply,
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
    return { cleanReply: replyText.trim(), extractedPrompt: null }
  }
}

export const handler = async (event) => {
  const method = event?.requestContext?.http?.method || event?.httpMethod || 'POST'

  if (method === 'OPTIONS') {
    return { statusCode: 204, body: '' }
  }

  if (method === 'GET') {
    return jsonResponse(200, {
      ok: true,
      service: 'mix-prompt-kimi-assistant',
      region: REGION,
      defaultModel: DEFAULT_MODEL_ID,
      authConfigured: Boolean(PASSCODE_HASH),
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
      error: 'รหัสเชื่อมต่อ AWS Kimi ไม่ถูกต้อง หรือยังไม่ได้ตั้งค่า (Unauthorized)',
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
  const mode = body?.mode === 'analyze_image' ? 'analyze_image' : 'chat'
  const maxTokens = Math.min(12288, Math.max(512, Number(body?.maxTokens) || 8192))

  const messages = sanitizeMessages(body?.messages || [])
  if (messages.length === 0) {
    return jsonResponse(400, { error: 'กรุณาพิมพ์ข้อความหรือแนบรูปภาพอย่างน้อย 1 รายการ' })
  }

  const systemText = buildSystemPrompt({
    customSystemPrompt: body?.systemPrompt,
    mode,
    identityLock: Boolean(body?.identityLock),
    personaBrief: body?.personaBrief,
    vaultSummary: body?.vaultSummary,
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

    const { cleanReply, extractedPrompt } = extractStructuredPrompt(rawText)
    const finalReply =
      cleanReply ||
      (extractedPrompt
        ? 'วิเคราะห์ภาพและสร้างพรอมต์เรียบร้อยแล้วครับ สามารถตรวจสอบรายละเอียดด้านล่างหรือกดนำเข้าคลังพรอมต์ได้ทันที'
        : rawText)

    return jsonResponse(200, {
      ok: true,
      modelId: requestedModel,
      reply: finalReply,
      reasoning: reasoning.trim(),
      extractedPrompt,
      stopReason: response?.stopReason || 'end_turn',
      usage: response?.usage || null,
      metrics: response?.metrics || null,
    })
  } catch (err) {
    console.error('Bedrock Converse error:', err)
    const code = err?.name || 'BedrockError'
    const status = code === 'ValidationException' ? 400 : code === 'ThrottlingException' ? 429 : 500
    return jsonResponse(status, {
      error: err?.message || 'เกิดข้อผิดพลาดขณะเรียก Kimi บน Amazon Bedrock',
      code,
    })
  }
}
