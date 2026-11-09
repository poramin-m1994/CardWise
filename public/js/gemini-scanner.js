/**
 * CardWise - Gemini AI Vision Scanner
 * Module for extracting credit card transactions from statement screenshots using Google Gemini API.
 */

const GEMINI_STORAGE_KEY = 'cardwise_gemini_api_key';

/**
 * Get stored Gemini API Key from localStorage
 */
export function getStoredGeminiKey() {
    return localStorage.getItem(GEMINI_STORAGE_KEY) || '';
}

/**
 * Save Gemini API Key to localStorage
 */
export function setStoredGeminiKey(key) {
    if (key && key.trim()) {
        localStorage.setItem(GEMINI_STORAGE_KEY, key.trim());
    } else {
        localStorage.removeItem(GEMINI_STORAGE_KEY);
    }
}

/**
 * Convert a File object to Base64 (data only, without data:image/...;base64, prefix)
 */
export function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = reader.result;
            const base64Data = result.split(',')[1];
            resolve({
                inlineData: {
                    data: base64Data,
                    mimeType: file.type || 'image/jpeg'
                }
            });
        };
        reader.onerror = (err) => reject(err);
        reader.readAsDataURL(file);
    });
}

/**
 * Discover active supported vision models for this API key
 */
async function discoverSupportedModels(cleanKey) {
    const candidateVersions = ['v1beta', 'v1'];
    for (const ver of candidateVersions) {
        try {
            const res = await fetch(`https://generativelanguage.googleapis.com/${ver}/models?key=${cleanKey}`);
            if (res.ok) {
                const data = await res.json();
                const available = (data.models || [])
                    .filter(m => {
                        const name = (m.name || '').toLowerCase();
                        const isNonVision = name.includes('tts') || 
                                            name.includes('audio') || 
                                            name.includes('transcribe') || 
                                            name.includes('embedding') || 
                                            name.includes('robotics') ||
                                            name.includes('banana');
                        return !isNonVision && Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent');
                    })
                    .map(m => ({
                        version: ver,
                        name: m.name.replace(/^models\//, '')
                    }));
                if (available.length > 0) {
                    return available;
                }
            }
        } catch (e) {
            console.warn(`[Gemini Scanner] Check models (${ver}) failed:`, e);
        }
    }
    return [];
}

/**
 * Scan one or more images using Gemini API to extract transaction list
 * 
 * @param {File[]} imageFiles - Array of image files
 * @param {Object} options - Configuration options
 * @param {string} options.apiKey - Google Gemini API Key
 * @param {number} options.year - Reference year (B.E. e.g. 2567 or C.E. e.g. 2024)
 * @param {string[]} options.categories - List of available categories for auto-matching
 * @param {string} [options.defaultCard] - Default card name to assign
 * @returns {Promise<Array>} Array of parsed transaction objects
 */
export async function scanImagesWithGemini(imageFiles, options = {}) {
    const { apiKey, year = (new Date().getFullYear() + 543), categories = [], defaultCard = '' } = options;

    if (!apiKey) {
        throw new Error('กรุณาระบุ Gemini API Key ก่อนทำการสแกนรูปภาพ');
    }

    const cleanKey = encodeURIComponent(apiKey.trim());

    if (!imageFiles || imageFiles.length === 0) {
        throw new Error('กรุณาเลือกหรืออัพโหลดรูปภาพอย่างน้อย 1 รูป');
    }

    // Convert all images to Gemini inlineData parts
    const imageParts = await Promise.all(imageFiles.map(file => fileToBase64(file)));

    const categoriesListStr = categories.length > 0 
        ? categories.join(', ') 
        : 'อาหาร, ช้อปปิ้ง, เดินทาง, บันเทิง, ค่าใช้จ่ายทั่วไป';

    const systemPrompt = `
คุณเป็นระบบ OCR และ Data Extraction ผู้เชี่ยวชาญด้านสลิปและสเตทเมนต์ประวัติการใช้บัตรเครดิต/สินเชื่อของไทย (เช่น UCHOOSE, K PLUS, SCB EASY, Krungthai NEXT ฯลฯ)
งานของคุณคืออ่านรูปภาพสกรีนช็อตประวัติการใช้งานบัตรเครดิต แล้วดึงข้อมูลรายการธุรกรรมแต่ละรายการออกมาเป็น JSON format อย่างเคร่งครัด

คำแนะนำในการสกัดข้อมูล:
1. ร้านค้า/รายละเอียด (note): สกัดชื่อร้านค้าหรือรายการให้ชัดเจน เช่น "OKII KATSU", "MRT-BEM", "SHOPEEPAY*SHOPEE", "Google YouTube", "TMN 7-11", "WWW.GRAB.COM"
2. วันที่ (date): แปลงวันที่ที่พบในภาพ (เช่น "01 พ.ย.", "31 ต.ค.", "04 พ.ย.") ให้เป็นรูปแบบ DD/MM/YYYY ตามปี พ.ศ. ที่ระบุ คือ ${year} (เช่น 01/11/${year})
   - ต.ค. = 10, พ.ย. = 11, ธ.ค. = 12, ม.ค. = 01, ก.พ. = 02, มี.ค. = 03, เม.ย. = 04, พ.ค. = 05, มิ.ย. = 06, ก.ค. = 07, ส.ค. = 08, ก.ย. = 09
3. ยอดเงิน (amount):
   - สำหรับรายการจ่ายเงินทั่วไป: ให้เป็นตัวเลขบวก เช่น 597.06, 242.00, 1555.00
   - สำหรับรายการเงินคืน (Cashback / Credit / CB) หรือยอดที่มีเครื่องหมายลบ (-): ให้เป็นตัวเลขติดลบ เช่น -25.00
4. ประเภทรายการพิเศษ (flags):
   - is_cashback: เป็น true ถ้ารายการนี้เป็นเงินคืน (Cashback / CB) หรือยอดติดลบ
   - is_pending_hold: เป็น true ถ้ามีข้อความ "รายการรอบันทึก" หรือเป็นยอดทดสอบวงเงิน 1.00 บาท
5. แนะนำหมวดหมู่ (category): เลือกหมวดหมู่ที่เหมาะสมที่สุด 1 หมวดหมู่จากรายการต่อไปนี้เท่านั้น:
   [${categoriesListStr}]
   หากไม่แน่ใจ ให้เลือกหมวดหมู่ที่ใกล้เคียงที่สุด หรือ "ค่าใช้จ่ายทั่วไป"

รูปแบบคำตอบ: ต้องตอบเป็น JSON Array ของ Objects เท่านั้น (ไม่มี Markdown code fence หรือข้อความอื่นนอกเหนือจาก JSON)
ตัวอย่างโครงสร้าง JSON:
[
  {
    "date": "01/11/${year}",
    "note": "OKII KATSU NONTHABURI THA",
    "amount": 597.06,
    "category": "อาหาร",
    "is_cashback": false,
    "is_pending_hold": false
  },
  {
    "date": "01/11/${year}",
    "note": "MRT-BEM",
    "amount": 1.00,
    "category": "เดินทาง",
    "is_cashback": false,
    "is_pending_hold": true
  },
  {
    "date": "01/11/${year}",
    "note": "CB SHOPEEPAY*SHOPEE BANGKOK",
    "amount": -25.00,
    "category": "ช้อปปิ้ง",
    "is_cashback": true,
    "is_pending_hold": false
  }
]
`;

    // 1. Discover available models for this key dynamically
    const discovered = await discoverSupportedModels(cleanKey);

    // 2. Build prioritized candidate list with working modern models first
    const preferredOrder = [
        'gemini-3.5-flash',
        'gemini-3.6-flash',
        'gemini-3.7-flash',
        'gemini-flash-latest',
        'gemini-3.1-flash-lite',
        'gemini-2.5-flash-image',
        'gemini-3.8-flash',
        'gemini-2.0-flash',
        'gemini-1.5-flash'
    ];

    let targetModels = [];

    if (discovered.length > 0) {
        // Match preferred models in order
        for (const pref of preferredOrder) {
            const found = discovered.filter(m => m.name.toLowerCase() === pref.toLowerCase());
            targetModels.push(...found);
        }
        // Add any remaining flash models (excluding preview/TTS)
        const remainingFlash = discovered.filter(m => 
            m.name.toLowerCase().includes('flash') && 
            !targetModels.some(t => t.name.toLowerCase() === m.name.toLowerCase())
        );
        targetModels.push(...remainingFlash);
    }

    // Fallback list if discovery returned nothing
    if (targetModels.length === 0) {
        targetModels = [
            { version: 'v1beta', name: 'gemini-3.5-flash' },
            { version: 'v1beta', name: 'gemini-3.6-flash' },
            { version: 'v1beta', name: 'gemini-flash-latest' },
            { version: 'v1beta', name: 'gemini-3.1-flash-lite' },
            { version: 'v1beta', name: 'gemini-2.5-flash-image' },
            { version: 'v1beta', name: 'gemini-3.8-flash' },
            { version: 'v1beta', name: 'gemini-2.0-flash' },
            { version: 'v1', name: 'gemini-1.5-flash' }
        ];
    }

    let lastError = null;

    for (const target of targetModels) {
        try {
            const url = `https://generativelanguage.googleapis.com/${target.version}/models/${target.name}:generateContent?key=${cleanKey}`;
            
            const payload = {
                contents: [
                    {
                        parts: [
                            { text: systemPrompt },
                            ...imageParts
                        ]
                    }
                ],
                generationConfig: {
                    temperature: 0.1,
                    responseMimeType: "application/json"
                }
            };

            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                const errMsg = errData.error?.message || `HTTP ${response.status} ${response.statusText}`;

                // If model not found or modality not supported (like TTS), try next model
                if (response.status === 404 || response.status === 503 || (response.status === 400 && (errMsg.includes('not supported') || errMsg.includes('modality')))) {
                    lastError = new Error(`Model ${target.name}: ${errMsg}`);
                    continue;
                }
                if (errMsg.includes('API key not valid')) {
                    throw new Error('Gemini API Key ไม่ถูกต้อง กรุณาตรวจสอบคีย์อีกครั้ง');
                }
                throw new Error(`Gemini API Error (${target.name}): ${errMsg}`);
            }

            const data = await response.json();
            const textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text;

            if (!textResponse) {
                throw new Error('ไม่พบข้อมูลผลลัพธ์จาก Gemini AI');
            }

            // Clean potential markdown fencing if present
            let cleanedText = textResponse.trim();
            if (cleanedText.startsWith('```json')) {
                cleanedText = cleanedText.replace(/^```json\s*/, '').replace(/\s*```$/, '');
            } else if (cleanedText.startsWith('```')) {
                cleanedText = cleanedText.replace(/^```\s*/, '').replace(/\s*```$/, '');
            }

            const parsedItems = JSON.parse(cleanedText);

            if (!Array.isArray(parsedItems)) {
                throw new Error('รูปแบบข้อมูลที่ AI ส่งกลับมาไม่ใช่รายการ (Array)');
            }

            // Assign default card and normalize fields
            return parsedItems.map((item, idx) => ({
                id: `scanned_${Date.now()}_${idx}`,
                selected: !item.is_pending_hold,
                date: item.date || dayjs().format(`DD/MM/${year}`),
                note: item.note || '',
                amount: typeof item.amount === 'number' ? item.amount : parseFloat(item.amount) || 0,
                category: item.category || (categories[0] || 'ทั่วไป'),
                card: defaultCard || '',
                is_cashback: Boolean(item.is_cashback || (item.amount < 0)),
                is_pending_hold: Boolean(item.is_pending_hold)
            }));

        } catch (err) {
            console.warn(`[Gemini Scanner] Failed with model ${target.name} (${target.version}):`, err);
            lastError = err;
            if (err.message && err.message.includes('API Key ไม่ถูกต้อง')) {
                throw err;
            }
        }
    }

    throw lastError || new Error('ไม่สามารถประมวลผลรูปภาพด้วย Gemini AI ได้');
}
