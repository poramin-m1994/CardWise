# 📘 คู่มือการใช้งานและการตั้งค่า CardWise (Firebase Edition)

คู่มือฉบับสมบูรณ์สำหรับการใช้งาน **CardWise** (เว็บแอปบันทึกรายจ่ายบัตรเครดิตและติดตาม Fixed Cost บน **Firebase Firestore**) ครอบคลุมตั้งแต่การตั้งค่าระบบที่จำเป็น วิธีใช้งานทุกฟีเจอร์ โครงสร้างข้อมูล DTO ไปจนถึงการแก้ไขปัญหาที่พบบ่อย

> 🌐 **Live Website**: https://cardwise-d7be7.web.app  
> 🔧 **เอกสารเทคนิค Firebase เพิ่มเติม**: [FIREBASE_SETUP.md](./FIREBASE_SETUP.md)

---

## สารบัญ

1. [ภาพรวมระบบและหน้าจอหลัก](#1-ภาพรวมระบบและหน้าจอหลัก)
2. [การตั้งค่าที่จำเป็นก่อนใช้งาน (Setup Checklist)](#2-การตั้งค่าที่จำเป็นก่อนใช้งาน-setup-checklist)
3. [คู่มือการใช้งานแต่ละหน้าจอ](#3-คู่มือการใช้งานแต่ละหน้าจอ)
   - [3.1 หน้าเข้าสู่ระบบ (`index.html`)](#31-หน้าเข้าสู่ระบบ-indexhtml)
   - [3.2 หน้าแดชบอร์ดและประวัติรายการ (`landing.html`)](#32-หน้าแดชบอร์ดและประวัติรายการ-landinghtml)
   - [3.3 กระดิ่งแจ้งเตือน Fixed Cost & การกระทบยอด](#33-กระดิ่งแจ้งเตือน-fixed-cost--การกระทบยอด)
   - [3.4 AI Statement Scanner (สแกนหลายรายการ)](#34-ai-statement-scanner-สแกนหลายรายการ)
   - [3.5 หน้าจัดการหมวดหมู่ & บัตร (`manage.html`)](#35-หน้าจัดการหมวดหมู่--บัตร-managehtml)
   - [3.6 หน้าจัดการ Fixed Cost (`fixed-cost.html`)](#36-หน้าจัดการ-fixed-cost-fixed-costhtml)
4. [การโอนย้ายข้อมูลจาก Google Sheets เดิม (One-Time Migration)](#4-การโอนย้ายข้อมูลจาก-google-sheets-เดิม-one-time-migration)
5. [โครงสร้างข้อมูล Firestore และ DTO](#5-โครงสร้างข้อมูล-firestore-และ-dto)
6. [คำสั่งสำหรับรันทดสอบและ Deploy](#6-คำสั่งสำหรับรันทดสอบและ-deploy)
7. [วิธีแก้ไขปัญหาที่พบบ่อย (Troubleshooting)](#7-วิธีแก้ไขปัญหาที่พบบ่อย-troubleshooting)

---

## 1. ภาพรวมระบบและหน้าจอหลัก

CardWise เป็น Static Web Application (ES Modules) ที่ทำงานร่วมกับ **Firebase Authentication** และ **Cloud Firestore** (พร้อม Offline Cache ในตัว) ประกอบด้วย 4 หน้าหลัก:

| หน้า | ไฟล์ | หน้าที่หลัก |
|---|---|---|
| **เข้าสู่ระบบ** | `public/index.html` | ล็อกอินด้วย Email/Password หรือ Google Sign-In |
| **แดชบอร์ด** | `public/landing.html` | สรุปยอดรายเดือน, กราฟ, จัดการรายการใช้จ่าย (เพิ่ม/แก้/ลบ), สแกนสลิป AI และแจ้งเตือน/กระทบยอด Fixed Cost |
| **หมวดหมู่ & บัตร** | `public/manage.html` | เพิ่ม/แก้ไขชื่อ/ลบ บัตรเครดิตและหมวดหมู่ + เครื่องมือย้ายข้อมูลจาก Google Sheets |
| **Fixed Cost** | `public/fixed-cost.html` | จัดการค่าใช้จ่ายประจำ / รายการผ่อนบัตร และติดตามยอดสะสม |

---

## 2. การตั้งค่าที่จำเป็นก่อนใช้งาน (Setup Checklist)

### 2.1 ตั้งค่า `firebaseConfig` ใน `public/config.yaml`

1. เปิด [Firebase Console → Project Settings](https://console.firebase.google.com/project/cardwise-d7be7/settings/general)
2. เลื่อนลงไปที่ **Your apps** → เลือก Web App (`</>`) → ในส่วน **SDK setup and configuration** เลือก **`Config`**
3. นำค่าที่ได้มาใส่ใน `public/config.yaml`:

```yaml
firebase:
  apiKey: "AIzaSy..."
  authDomain: "cardwise-d7be7.firebaseapp.com"
  projectId: "cardwise-d7be7"
  storageBucket: "cardwise-d7be7.firebasestorage.app"
  messagingSenderId: "566484288479"
  appId: "1:566484288479:web:..."
  measurementId: "G-..."
  collections:
    transactions: "transactions"
    cards: "cards"
    categories: "categories"
    fixed_costs: "fixedCosts"
```

> **หมายเหตุ:** ค่า `firebaseConfig` ฝั่ง Web เป็น public identifier ไม่ใช่ secret key การป้องกันข้อมูลจริงจะควบคุมผ่าน Firebase Authentication และ `firestore.rules`

---

### 2.2 เปิดใช้งาน Firebase Authentication

1. เปิด [Firebase Console → Authentication](https://console.firebase.google.com/project/cardwise-d7be7/authentication) → กด **Get started** (หากยังไม่เคยเปิด)
2. ในแท็บ **Sign-in method**:
   - เปิด **Google** → เลือก Support email → กด **Save**
   - *(ทางเลือก)* เปิด **Email/Password** → กด **Save** และสร้างบัญชีในแท็บ **Users**
3. ในแท็บ **Settings → Authorized domains**:
   - ตรวจสอบว่ามี `cardwise-d7be7.web.app` และ `localhost`
   - หากใช้ VS Code Live Server (`127.0.0.1:5500`) ให้เพิ่ม `127.0.0.1` หรือเปิดผ่าน `http://localhost:5500/public/index.html` แทน

---

### 2.3 ตั้งค่าสิทธิ์เข้าถึงฐานข้อมูล (`firestore.rules`)

ไฟล์ `firestore.rules` จำกัดสิทธิ์ให้อ่าน/เขียนได้เฉพาะบัญชีที่ระบุไว้ใน `isAllowedUser()` เพื่อความปลอดภัยของข้อมูลการเงินส่วนตัว:

```javascript
function isAllowedUser() {
  return request.auth != null
    && request.auth.token.email in ['keroro5661@gmail.com'];
}
```

- **ต้องการเพิ่มอีเมลผู้ใช้งานอื่น**: เพิ่มอีเมลต่อท้ายใน array เช่น `['keroro5661@gmail.com', 'second@gmail.com']`
- **Deploy Rules ขึ้น Firebase**:
  ```bash
  firebase login --reauth
  firebase deploy --only firestore:rules,firestore:indexes
  ```
  *(หรือคัดลอกเนื้อหาจาก `firestore.rules` ไปวางใน Firebase Console → Firestore Database → Rules แล้วกด **Publish**)*

---

### 2.4 ตั้งค่า Gemini API Key (สำหรับฟีเจอร์ AI Statement Scanner)

ฟีเจอร์ **สแกนหลายรายการ** ใช้ Google Gemini API ในการอ่านภาพสลิป/ใบแจ้งหนี้:
1. ขอ API Key ได้ที่ [Google AI Studio](https://aistudio.google.com/app/apikey)
2. เปิดหน้าแดชบอร์ด (`landing.html`) → กดปุ่ม **สแกนหลายรายการ** → กรอก Gemini API Key ในช่องตั้งค่าภายในหน้าต่าง Scanner (ระบบจะเก็บไว้เฉพาะใน `localStorage` ของเบราว์เซอร์คุณ ไม่ได้อัปโหลดขึ้นเซิร์ฟเวอร์)

---

### 2.5 ตั้งค่า Cache Header บน Firebase Hosting (`firebase.json`)

ไฟล์ `firebase.json` ตั้งค่า `Cache-Control: no-cache` สำหรับ `**/*.@(html|js|yaml)` ไว้ให้แล้ว เพื่อป้องกันเบราว์เซอร์จำไฟล์ JS/Config เก่าค้างหลัง deploy เวอร์ชันใหม่

---

## 3. คู่มือการใช้งานแต่ละหน้าจอ

### 3.1 หน้าเข้าสู่ระบบ (`index.html`)

- **เข้าสู่ระบบด้วย Google**: กดปุ่ม **เข้าสู่ระบบด้วย Google** แล้วเลือกบัญชีที่อนุญาตไว้ใน `firestore.rules`
- **เข้าสู่ระบบด้วย Email/Password**: กรอกอีเมลและรหัสผ่านที่สร้างไว้ใน Firebase Console → Authentication → Users
- **หากล็อกอินค้างไว้อยู่แล้ว**: ระบบจะพาเข้าหน้าแดชบอร์ด (`landing.html`) ให้อัตโนมัติ
- **สลับธีม**: กดปุ่มด้านล่างสุดเพื่อสลับระหว่าง Dark Mode และ Light Mode

---

### 3.2 หน้าแดชบอร์ดและประวัติรายการ (`landing.html`)

#### การดูภาพรวมและการกรองข้อมูล
- **เลือกเดือน/ปี**: ใช้ตัวเลือกเดือนด้านขวาบนแล้วกด **ดูข้อมูล** เพื่อดูยอดใช้จ่าย, เปรียบเทียบกับเดือนก่อนหน้า, กราฟสัดส่วนหมวดหมู่ และแนวโน้ม 6 เดือนย้อนหลัง
- **ตัวกรอง (Filter)**: กดปุ่มรูปกรวยในส่วนประวัติรายการเพื่อกรองตามบัตรเครดิต, หมวดหมู่ หรือค้นหาจากบันทึกช่วยจำ
- **ปุ่ม Sync**: กดปุ่มรีเฟรชด้านบนซ้ายเพื่อดึงข้อมูลล่าสุดจาก Firestore ทันที

#### การเพิ่ม / แก้ไข / ลบรายการใช้จ่าย
- **เพิ่มรายการใหม่**: กดปุ่ม **`+`** สีเขียวมุมขวาล่าง → กรอกจำนวนเงิน (ใส่ค่าติดลบได้กรณี Cashback/คืนเงิน), วันที่, บัตร, หมวดหมู่ และบันทึกช่วยจำ → กดบันทึก
- **แก้ไขรายการ**: กดปุ่มรูป **ดินสอ (✏️)** ท้ายรายการที่ต้องการ → แก้ไขข้อมูลในหน้าต่างที่เปิดขึ้น → กดบันทึกการแก้ไข
- **ลบรายการ**: กดปุ่มรูป **ถังขยะ (🗑️)** ท้ายรายการ → ยืนยันการลบ ระบบจะลบออกจาก Firestore และคำนวณยอดรวม/กราฟใหม่ทันที

---

### 3.3 กระดิ่งแจ้งเตือน Fixed Cost & การกระทบยอด

ไอคอน **กระดิ่ง (🔔)** มุมขวาบนจะแสดงจำนวนรายการ Fixed Cost ที่ **ครบกำหนดวันนี้** หรือ **เลยกำหนดชำระในเดือนปัจจุบัน** (และยังไม่มีรายการจ่ายในเดือนนั้น)

ในการ์ดแจ้งเตือนแต่ละรายการมีปุ่มทำงาน **2 แบบ**:

1. **ปุ่ม `จ่ายแล้ว` (กระทบยอดกับรายการที่มีอยู่แล้ว)** — แนะนำเมื่อคุณบันทึกหรือสแกนยอดนั้นเข้าแอปไปแล้ว:
   - กดปุ่ม **`จ่ายแล้ว`** สีเขียว mint → หน้าต่าง **กระทบยอด Fixed Cost** จะเปิดขึ้นพร้อมรายการใช้จ่ายทั้งหมดในเดือนปัจจุบัน
   - สลับดูได้ระหว่างแท็บ **`หมวด Fixed Cost`** และ **`ทุกรายการในเดือนนี้`** (ระบบจัดรายการที่หมวดหรือบัตรตรงกันไว้ด้านบนสุดให้อัตโนมัติ) พร้อมช่องค้นหา
   - ติ๊กเลือกรายการที่ต้องการนำมากระทบยอด (เลือกได้ 1 รายการหรือหลายรายการหากแบ่งจ่าย)
   - กด **ยืนยันกระทบยอด (จ่ายแล้ว)** → ระบบจะอัปเดต `fixedCostId` และแท็ก `[Fixed Cost: ชื่อรายการ]` ลงในรายการเดิมบน Firestore **โดยไม่สร้างรายการซ้ำ** และเคลียร์การแจ้งเตือนให้อัตโนมัติ

2. **ปุ่ม `ชำระเงิน` (สร้างรายการจ่ายใหม่)** — ใช้เมื่อยังไม่ได้บันทึกรายการนั้นในเดือนนี้:
   - กดปุ่ม **`ชำระเงิน`** → กรอกยอดที่จ่ายจริง, วันที่, บัตร และบันทึกเพิ่มเติม → กดยืนยัน
   - ระบบจะสร้างรายการใหม่ใน `transactions` พร้อมผูก `fixedCostId` และหมวด `Fixed Cost` ให้อัตโนมัติ

---

### 3.4 AI Statement Scanner (สแกนหลายรายการ)

1. กดปุ่ม **สแกนหลายรายการ** บนหน้าแดชบอร์ด
2. อัปโหลดภาพสลิปหรือใบแจ้งหนี้บัตรเครดิต (รองรับหลายรูปพร้อมกัน)
3. กดสแกนให้ Gemini AI แยกรายการ วันที่ ยอดเงิน หมวดหมู่ และรายละเอียดให้อัตโนมัติ
4. ตรวจสอบ/แก้ไขข้อมูลในตาราง Preview แล้วกดบันทึก — ระบบจะส่งขึ้น Firestore ด้วย **Batch Write** พร้อมกันในครั้งเดียว (รวดเร็วและไม่ตกหล่น)

---

### 3.5 หน้าจัดการหมวดหมู่ & บัตร (`manage.html`)

- **เพิ่มบัตร / หมวดหมู่ใหม่**: พิมพ์ชื่อแล้วกด **`+ เพิ่ม`** (ระบบตรวจสอบชื่อซ้ำอัตโนมัติ)
- **แก้ไขชื่อ (Rename)**: กดปุ่มรูป **ดินสอ (✏️)** ข้างรายการ → แก้ชื่อใหม่ใน Modal → กดบันทึก
- **ลบรายการ**: กดปุ่มรูป **ถังขยะ (🗑️)** → ยืนยันเพื่อลบออกจาก Firestore

---

### 3.6 หน้าจัดการ Fixed Cost (`fixed-cost.html`)

- **เพิ่มรายการใหม่**: กดปุ่มเพิ่ม Fixed Cost แล้วระบุ:
  - **ชื่อรายการ** (เช่น `GOMO`, `Netflix`, `ผ่อน iPhone`)
  - **บัตรที่ผูก**
  - **ประเภท**: `ทั่วไป` (ค่าบริการรายเดือน) หรือ `ผ่อนบัตร` (มีเป้าหมายยอดรวม)
  - **วันครบกำหนดชำระ** (`1–31` ของทุกเดือน)
  - **ยอดเป้าหมาย (บาท)** *(ไม่บังคับ — ใช้คำนวณแถบความคืบหน้าและยอดคงเหลือ)*
  - **วันสิ้นสุด** *(ไม่บังคับ — เมื่อเลยเดือนสิ้นสุดระบบจะหยุดแจ้งเตือนอัตโนมัติ)*
- **แก้ไขรายการ**: กดปุ่มรูป **ดินสอ (✏️)** บนการ์ดรายการเพื่อแก้ไขข้อมูลทั้งหมด
- **ลบรายการ**: กดปุ่มรูป **ถังขยะ (🗑️)** เพื่อลบออกจาก Firestore

---

## 4. การโอนย้ายข้อมูลจาก Google Sheets เดิม (One-Time Migration)

สำหรับผู้ที่เคยเก็บข้อมูลไว้ใน Google Sheets เดิม:
1. ตรวจสอบว่า `google_sheets.script_url` ใน `public/config.yaml` ยังชี้ไปที่ Web App URL เดิม
2. เปิดหน้า **หมวดหมู่ & บัตร (`manage.html`)** → เลื่อนลงมาที่การ์ด **ย้ายข้อมูลจาก Google Sheets (ONE-TIME MIGRATION)**
3. กดปุ่ม **เริ่มย้ายข้อมูลเข้า Firestore** และยืนยัน
4. ระบบจะดึงข้อมูลทั้ง 4 ชีต (`Cards`, `Categories`, `FixedCosts`, `Data`) แปลงผ่าน DTO และบันทึกลง Firestore พร้อมแสดง Log ความคืบหน้าและสรุปจำนวนที่เพิ่ม/ข้าม
5. ระบบป้องกันข้อมูลซ้ำ (**Idempotent**) ด้วย `legacyKey` และชื่อรายการ สามารถกดรันซ้ำได้อย่างปลอดภัย

---

## 5. โครงสร้างข้อมูล Firestore และ DTO

ไฟล์ DTO ทั้งหมดอยู่ที่ `public/js/dto/` และถูกใช้งานผ่าน `Firestore Converter` ใน `public/js/firestore-service.js`:

| Collection | DTO Class | ฟิลด์สำคัญ | หมายเหตุ |
|---|---|---|---|
| `transactions` | `TransactionDTO` | `date` (พ.ศ. `DD/MM/YYYY`), `dateIso` (`YYYY-MM-DD`), `amount`, `card`, `category`, `note`, `fixedCostId`, `legacyKey`, `createdAt`, `updatedAt` | `amount` ติดลบได้ (เงินคืน/Cashback) |
| `cards` | `CardDTO` | `name`, `createdAt`, `updatedAt` | กันชื่อซ้ำแบบไม่สนตัวพิมพ์เล็ก-ใหญ่ |
| `categories` | `CategoryDTO` | `name`, `createdAt`, `updatedAt` | กันชื่อซ้ำแบบไม่สนตัวพิมพ์เล็ก-ใหญ่ |
| `fixedCosts` | `FixedCostDTO` | `name`, `card`, `type`, `due_day` (1–31), `end_date`, `endDateIso`, `target_amount`, `created_at`, `createdAt`, `updatedAt` | จับคู่การจ่ายผ่านทั้ง `fixedCostId` และ `[Fixed Cost: ชื่อ]` |

---

## 6. คำสั่งสำหรับรันทดสอบและ Deploy

```bash
# 1. รัน Unit Tests ของ DTO และตัวแปลงวันที่ พ.ศ. <-> ISO
node --test tests/dto.test.mjs

# 2. รันทดสอบบนเครื่อง (Local HTTP Server)
python3 -m http.server -d public 8080
# เปิดที่ http://localhost:8080/index.html

# 3. Login Firebase CLI (กรณี token หมดอายุ)
firebase login --reauth

# 4. Deploy เฉพาะ Firestore Rules & Indexes
firebase deploy --only firestore:rules,firestore:indexes

# 5. Deploy เฉพาะหน้าเว็บขึ้น Firebase Hosting
firebase deploy --only hosting

# 6. Deploy ทั้งหมดพร้อมกัน
firebase deploy
```

---

## 7. วิธีแก้ไขปัญหาที่พบบ่อย (Troubleshooting)

| ปัญหา / Error | สาเหตุ | วิธีแก้ |
|---|---|---|
| **หน้า Login แจ้งเตือนสีเหลือง `ยังไม่ได้ตั้งค่า Firebase Config`** | ยังไม่ได้กรอก `apiKey`, `messagingSenderId`, `appId` ใน `public/config.yaml` | ดึงค่าจาก Firebase Console → Project Settings → Your apps → Config มาใส่ใน `public/config.yaml` |
| **`auth/configuration-not-found`** | ยังไม่ได้เปิดใช้งาน Firebase Authentication ในโปรเจกต์ | เปิด Authentication ใน Firebase Console → กด **Get started** → เปิด Google / Email-Password |
| **`auth/unauthorized-domain`** | เปิดผ่าน domain ที่ยังไม่ได้อนุญาต (เช่น `127.0.0.1`) | เพิ่ม domain ใน Authentication → Settings → Authorized domains หรือเปิดผ่าน `localhost` แทน |
| **`Missing or insufficient permissions.`** | ยังไม่ได้ deploy `firestore.rules` หรืออีเมลที่ใช้ล็อกอินไม่อยู่ใน `isAllowedUser()` | ตรวจสอบอีเมลใน `firestore.rules` แล้วรัน `firebase deploy --only firestore:rules` |
| **`The requested module '...' does not provide an export named ...`** | เบราว์เซอร์จำ cache ไฟล์ JS เก่าก่อนอัปเดต | กด Hard Refresh (`Cmd + Shift + R` บน Mac หรือ `Ctrl + Shift + R` บน Windows) |
| **Firebase CLI แจ้ง `HTTP 401` / Token expired** | Session ของ Firebase CLI หมดอายุ | รัน `firebase login --reauth` แล้วกดอนุญาตในเบราว์เซอร์ |
