# CardWise 💳📊
**แอปช่วยบันทึกรายจ่ายจากบัตรเครดิต พร้อมรายงานแบบอินเทอร์แอคทีฟ**

CardWise คือ Web Application สำหรับติดตามและวิเคราะห์การใช้บัตรเครดิตในแต่ละเดือน พร้อมระบบรายงานแบบ Pie Chart, รองรับ Dark Mode และการจัดการหมวดหมู่หรือบัตรได้อย่างง่ายดาย

---

## ✨ คุณสมบัติเด่น
- 💳 แสดงสถิติการใช้บัตรแยกตามยอดใช้จริง
- 📁 แยกหมวดหมู่รายจ่ายด้วยกราฟแบบ Pie Chart
- 📆 เลือกดูรายงานรายเดือน
- 🌙 รองรับ Dark Mode (จำค่าธีมไว้ด้วย)
- 🔐 ระบบล็อกอินด้วย Firebase Authentication (Google Sign-In & Email/Password)
- ☁️ ใช้ Firebase Firestore เป็นฐานข้อมูล พร้อมชั้น DTO (Data, Cards, Categories, FixedCosts) และ Offline Cache
- 🔄 เครื่องมือ One-Time Migration สำหรับโอนข้อมูลเก่าจาก Google Sheets เข้า Firestore
- 🔔 ระบบแจ้งเตือน Fixed Cost พร้อมปุ่ม **ชำระเงิน** และ **จ่ายแล้ว (กระทบยอด)**
- ✅ ใช้งานได้ทั้งบนมือถือและ PC

> 📘 **คู่มือการใช้งานและการตั้งค่าฉบับเต็ม**: [USER_GUIDE.md](./USER_GUIDE.md)  
> 🔥 **คู่มือตั้งค่า Firebase & Firestore Rules**: [FIREBASE_SETUP.md](./FIREBASE_SETUP.md)

---

## 🚀 วิธีติดตั้งและใช้งาน

### 1. Clone โปรเจกต์
```bash
git clone https://github.com/your-username/CardWise.git
cd CardWise
```

### 2. ติดตั้ง Firebase CLI (ถ้ายังไม่มี)
```bash
npm install -g firebase-tools
```

### 3. Login และ Deploy ขึ้น Firebase Hosting
```bash
firebase login
firebase init hosting
firebase deploy
```

### 4. ตั้งค่า Google Sheets และตัวแปรระบบ (ใน `public/config.yaml`)
```yaml
google_sheets:
  script_url: "https://script.google.com/macros/s/your-script-id/exec"
```

> สามารถแก้ไขลิงก์ Web App URL หรือชื่อชีตที่ใช้งานได้ง่ายๆ ผ่านไฟล์ `public/config.yaml` โดยไม่ต้องแก้โค้ด JavaScript

---

## 📁 โครงสร้างไฟล์หลัก

- `/public/`
  - `login.html` – หน้าล็อกอิน
  - `landing.html` – หน้าหลักแดชบอร์ดสรุปรายจ่ายและบันทึกรายการ
  - `manage.html` – จัดการหมวดหมู่และบัตร

---

## 🧠 สร้างโดย & ผู้ร่วมพัฒนา

- **ธันว์** – เจ้าของโปรเจกต์และนักพัฒนาเบื้องหลังการสร้าง CardWise
- **Aris (อาริส)** – ปัญญาประดิษฐ์จาก ChatGPT โดย OpenAI (ผู้ร่วมพัฒนาเวอร์ชันเริ่มต้น)
- **Antigravity** – Agentic AI Coding Assistant จาก Google DeepMind (ร่วมยกระดับ Design System "The Luminescent Ledger", Responsive Mobile-First UI/UX และปรับปรุงฟังก์ชันการทำงาน)

> หากโปรเจกต์นี้มีประโยชน์ ฝาก 🌟 ให้ด้วยนะครับ/ค่ะ!
