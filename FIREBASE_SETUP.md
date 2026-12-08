# 🔥 CardWise — คู่มือการตั้งค่าและใช้งาน Firebase (Firestore & Auth)

เอกสารนี้สรุปสถาปัตยกรรมฐานข้อมูล **Firebase Firestore**, โครงสร้าง **DTO**, ขั้นตอนการตั้งค่าบน **Firebase Console / CLI**, การโอนย้ายข้อมูลเก่าจาก Google Sheets และแนวทางแก้ปัญหาที่พบบ่อย

---

## 1. ภาพรวมสถาปัตยกรรมและโครงสร้าง DTO

CardWise เชื่อมต่อกับ **Cloud Firestore** และ **Firebase Authentication** ผ่าน **Firebase Web SDK v11 (Modular ESM ผ่าน CDN)** โดยเปิดใช้ `persistentLocalCache` (Offline Cache) และใช้ชั้น **DTO + Firestore Converter** แยกตามแต่ละข้อมูลในโฟลเดอร์ `public/js/dto/`:

| ข้อมูลเดิม (Google Sheets) | Firestore Collection | DTO Class & ไฟล์ | ฟิลด์หลัก |
|---|---|---|---|
| `Data` | `transactions` | `TransactionDTO` (`public/js/dto/transaction.dto.js`) | `id`, `date` (พ.ศ. `DD/MM/YYYY`), `dateIso` (`YYYY-MM-DD`), `amount` (`number`), `card`, `category`, `note`, `fixedCostId`, `legacyKey`, `createdAt`, `updatedAt` |
| `Cards` | `cards` | `CardDTO` (`public/js/dto/card.dto.js`) | `id`, `name`, `createdAt`, `updatedAt` |
| `Categories` | `categories` | `CategoryDTO` (`public/js/dto/category.dto.js`) | `id`, `name`, `createdAt`, `updatedAt` |
| `FixedCosts` | `fixedCosts` | `FixedCostDTO` (`public/js/dto/fixed-cost.dto.js`) | `id`, `name`, `card`, `type` (`'ทั่วไป'` \| `'ผ่อนบัตร'`), `due_day` (`1..31`), `end_date` (พ.ศ.), `endDateIso` (ISO), `target_amount` (`number \| null`), `created_at`, `createdAt`, `updatedAt` |

### ไฟล์แกนหลักของระบบ Firebase
- `public/config.yaml` & `public/js/config.js` — เก็บค่า `firebaseConfig` และชื่อ collections
- `public/js/firebase.js` — เริ่มต้น Firebase App, Auth และ Firestore (พร้อม offline persistence)
- `public/js/auth.js` & `public/js/login-handler.js` — ระบบล็อกอิน (Email/Password + Google Sign-In) และการตรวจสิทธิ์ (`requireAuth`, `logout`)
- `public/js/firestore-service.js` — Repository กลางสำหรับ CRUD ครบทุก collection (`get*`, `create*`, `update*`, `delete*`, `createTransactionsBatch`)
- `public/js/migration.js` — เครื่องมือ One-Time Migration สำหรับโอนข้อมูลจาก Google Sheets เข้า Firestore แบบป้องกันข้อมูลซ้ำ
- `firestore.rules` & `firestore.indexes.json` — กฎความปลอดภัยและ Index ของ Cloud Firestore

---

## 2. ขั้นตอนการตั้งค่า Firebase Console

### ขั้นตอนที่ 1: ดึงค่า `firebaseConfig` มาใส่ใน `public/config.yaml`

1. เข้า **Firebase Console** ของโปรเจกต์ `cardwise-d7be7`:
   - เปิดลิงก์: https://console.firebase.google.com/project/cardwise-d7be7/settings/general
   - หรือกดรูปเฟือง ⚙️ ข้าง **Project Overview** → เลือก **Project settings**
2. เลื่อนลงมาที่หัวข้อ **Your apps**:
   - **หากมี Web app (`</>`) อยู่แล้ว**: คลิกเลือกแอป (เช่น `cardwise`)
   - **หากยังไม่มี**: กดปุ่ม **Add app** → เลือกไอคอน **`</>` (Web)** → ตั้งชื่อแอป → กด **Register app**
3. ตรงหัวข้อ **SDK setup and configuration** ให้คลิกเลือกตัวเลือก **`Config`** (ข้างๆ `npm` และ `CDN`)
4. คัดลอกค่า `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId` (และ `measurementId` ถ้ามี) มาใส่ในไฟล์ `public/config.yaml`:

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

> **หมายเหตุ:** ค่า `firebaseConfig` ฝั่ง Web เป็นตัวระบุโปรเจกต์ (public identifier) ไม่ใช่ secret key สามารถเก็บใน `public/config.yaml` ได้อย่างปลอดภัย โดยความปลอดภัยของข้อมูลจะถูกควบคุมด้วย **Firebase Authentication + Firestore Security Rules**

---

### ขั้นตอนที่ 2: เปิดใช้งาน Firebase Authentication

1. เข้าหน้า Authentication:
   - https://console.firebase.google.com/project/cardwise-d7be7/authentication
2. กดปุ่ม **Get started** (หากยังไม่เคยเปิดใช้งาน)
3. ในแท็บ **Sign-in method**:
   - **Google Sign-In**: คลิก **Google** → เปิด **Enable** → เลือก Support email → กด **Save**
   - **Email/Password**: กด **Add new provider** → เลือก **Email/Password** → เปิด **Enable** → กด **Save** (แล้วสร้างบัญชีผู้ใช้ในแท็บ **Users**)
4. **ตั้งค่า Authorized domains** (สำคัญมากสำหรับการรันทดสอบในเครื่อง):
   - ไปที่แท็บ **Authentication → Settings → Authorized domains**
   - ตรวจสอบว่ามี `localhost` และ domain ของ Hosting (`cardwise-d7be7.web.app`)
   - หากเปิดผ่าน VS Code Live Server ด้วย `127.0.0.1:5500` ให้กด **Add domain** เพิ่ม `127.0.0.1` หรือเปิด URL เป็น `http://localhost:5500/public/index.html` แทน

---

### ขั้นตอนที่ 3: ตั้งค่าและ Deploy Firestore Security Rules

ไฟล์ `firestore.rules` ในโปรเจกต์กำหนดสิทธิ์ให้เฉพาะอีเมลที่อนุญาตสามารถอ่าน/เขียนได้ และตรวจสอบโครงสร้างข้อมูลเบื้องต้นก่อนบันทึก

#### การเพิ่มหรือแก้ไขอีเมลที่ได้รับอนุญาต
แก้ไขฟังก์ชัน `isAllowedUser()` ในไฟล์ `firestore.rules`:
```javascript
function isAllowedUser() {
  return request.auth != null
    && request.auth.token.email in ['keroro5661@gmail.com'];
    // หากต้องการเพิ่มอีเมลอื่น ให้เพิ่มต่อใน array เช่น:
    // && request.auth.token.email in ['keroro5661@gmail.com', 'other@example.com'];
}
```

#### วิธี Deploy Rules ขึ้น Firebase (เลือกได้ 2 วิธี)

**วิธี A: ผ่าน Firebase CLI (แนะนำ)**
```bash
# กรณี session CLI หมดอายุ ให้ re-authenticate ก่อน
firebase login --reauth

# Deploy เฉพาะ Firestore Rules และ Indexes
firebase deploy --only firestore:rules,firestore:indexes
```

**วิธี B: ผ่านหน้าเว็บ Firebase Console**
1. เปิด https://console.firebase.google.com/project/cardwise-d7be7/firestore/databases/-default-/rules
2. คัดลอกเนื้อหาจากไฟล์ `firestore.rules` ไปวางแทนของเดิมแล้วกด **Publish**

---

## 3. การโอนย้ายข้อมูลเก่าจาก Google Sheets (One-Time Migration)

1. ตรวจสอบว่าใน `public/config.yaml` ยังมี `google_sheets.script_url` ชี้ไปยัง Apps Script เดิม
2. เปิดแอปแล้วเข้าสู่ระบบด้วยบัญชีที่ได้รับอนุญาต
3. ไปที่หน้า **หมวดหมู่ & บัตร (`manage.html`)**
4. เลื่อนลงมาที่การ์ด **ย้ายข้อมูลจาก Google Sheets (One-Time Migration)** แล้วกดปุ่ม **เริ่มย้ายข้อมูลเข้า Firestore**
5. ระบบจะดึงข้อมูลทั้ง 4 ชีต (`Cards`, `Categories`, `FixedCosts`, `Data`) แปลงผ่าน DTO และบันทึกลง Firestore อัตโนมัติแบบ **Idempotent** (สามารถกดรันซ้ำได้โดยไม่สร้างรายการซ้ำ)

---

## 4. การทดสอบและการ Deploy

### รัน Unit Tests ของ DTO และ Date Utils
```bash
node --test tests/dto.test.mjs
```

### รันทดสอบในเครื่อง (Local Dev)
```bash
# ใช้ Python HTTP Server หรือ VS Code Live Server (แนะนำเปิดผ่าน localhost)
python3 -m http.server -d public 8080
# เปิด http://localhost:8080/index.html
```

### Deploy ขึ้น Firebase Hosting
```bash
firebase deploy --only hosting
# หรือ deploy ทั้ง Hosting + Firestore Rules พร้อมกัน
firebase deploy
```

---

## 5. แก้ไขปัญหาที่พบบ่อย (Troubleshooting)

| อาการ / ข้อความ Error | สาเหตุ | วิธีแก้ไข |
|---|---|---|
| **กล่องเตือนสีเหลือง: `ยังไม่ได้ตั้งค่า Firebase Config`** (`missing apiKey, appId`) | ยังไม่ได้กรอกค่า `apiKey`, `messagingSenderId`, `appId` ใน `public/config.yaml` | ทำตาม [ขั้นตอนที่ 1](#ขั้นตอนที่-1-ดึงค่า-firebaseconfig-มาใส่ใน-publicconfigyaml) เพื่อนำค่าจาก **Project Settings → Your apps → Config** มาใส่ใน `public/config.yaml` |
| **`FirebaseError: Error (auth/configuration-not-found)`** (`CONFIGURATION_NOT_FOUND`) | ยังไม่ได้กดเปิดใช้งานบริการ **Firebase Authentication** บน Firebase Console | ทำตาม [ขั้นตอนที่ 2](#ขั้นตอนที่-2-เปิดใช้งาน-firebase-authentication) กด **Get started** และเปิด **Google** / **Email/Password** |
| **`FirebaseError: Error (auth/unauthorized-domain)`** | เปิดหน้าเว็บจาก domain ที่ไม่ได้อยู่ใน Authorized domains (เช่น `127.0.0.1`) | เพิ่ม `127.0.0.1` ใน **Authentication → Settings → Authorized domains** หรือเปิดผ่าน `http://localhost:...` แทน |
| **`Missing or insufficient permissions.`** ตอนอ่าน/เขียน หรือตอนรัน Migration | 1) ยังไม่ได้ deploy `firestore.rules` ขึ้น Firebase<br>2) อีเมลที่ใช้ล็อกอินไม่อยู่ใน `isAllowedUser()` ของ `firestore.rules` | ตรวจสอบอีเมลใน `firestore.rules` แล้วรัน `firebase deploy --only firestore:rules` (หรือวางใน Firebase Console → Firestore → Rules แล้วกด **Publish**) |
| **Firebase CLI ฟ้อง `HTTP 401` / Authentication Error** | OAuth token ของ Firebase CLI ในเครื่องหมดอายุ | รัน `firebase login --reauth` แล้วกดอนุญาตในเบราว์เซอร์ |
