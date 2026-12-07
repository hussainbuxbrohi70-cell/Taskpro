# TaskPro

Ek mukammal full-stack task management website: **Python backend + SQLite database + responsive frontend**.
Koi package install nahi karna padta (sirf Python 3.8+ chahiye).

## Chalane ka tareeqa

```bash
cd taskpro
python3 server.py
```

Phir browser mein kholein: **http://localhost:8000**

- Pehli baar chalne par 100 tasks database mein khud ban jate hain.
- Pehla **admin account** bhi khud banta hai. Email `admin@taskpro.local` hoti hai aur password terminal mein
  print hota hai (aur `data/FIRST_ADMIN_LOGIN.txt` mein save hota hai). Login ke baad password badal lein
  (My Account > Change password) aur woh file delete kar dein.
- Apni email/password se admin banane ke liye:
  `TASKPRO_ADMIN_EMAIL=you@example.com TASKPRO_ADMIN_PASSWORD='StrongPass123' python3 server.py`
  (sirf us waqt jab database mein abhi koi admin na ho), ya baad mein:
  `python3 server.py create-admin you@example.com "Your Name"`

## Emails (verification aur password reset)

- **SMTP set nahi hai (development)**: emails bhejne ke bajaye **http://localhost:8000/dev/mailbox** par dikhai jati
  hain (sirf isi computer se nazar aata hai). Wahan se verification / reset link kholein.
- **Asli emails**: ye environment variables set karein:

```bash
export TASKPRO_SMTP_HOST=smtp.gmail.com
export TASKPRO_SMTP_PORT=587
export TASKPRO_SMTP_USER=you@gmail.com
export TASKPRO_SMTP_PASSWORD='app-password'
export TASKPRO_SMTP_FROM='TaskPro <you@gmail.com>'
export TASKPRO_BASE_URL=https://your-domain.com     # emails ke links yahan se bante hain
```

## Live server (production) ke liye

1. Server ko HTTPS reverse proxy (Nginx/Caddy) ke peeche chalayein.
2. `TASKPRO_BASE_URL=https://your-domain.com`, `TASKPRO_TRUST_PROXY=1` aur `TASKPRO_HOST=0.0.0.0` set karein
   (https par cookies khud `Secure` ho jati hain).
3. SMTP set karein (upar dekhein), warna verification emails nahi jayengi.
4. `data/taskpro.db` ka regular backup lein. Saara data isi ek file mein hai.

Baqi settings: `PORT` (default 8000), `TASKPRO_DATA_DIR` (database ka folder).

## Kaise kaam karta hai

| Hissa | Tafseel |
|---|---|
| Login / Register | Email + password, Remember Me, registration ke baad Login page par redirect |
| Email verification | Verify kiye baghair login nahi hota; link 24 ghante valid |
| Forgot / Reset password | 30 minute ka ek-baar-istemal link; reset ke baad purane sessions band |
| Tasks 1-100 | Tarteeb se. Task 1 available, baqi Locked. Admin approve kare to agla task khud unlock |
| Status | Locked, Available, In Progress, Completed (server tay karta hai) |
| Submission | Server par validate hoti hai (min length, link, duplicate/filler text); admin approve ya reject karta hai |
| Admin panel | Users, user profile, tasks add/edit/delete, submissions review, completed tasks, user management, activity log |
| User profile | Naam/mobile update, password change, completed tasks, progress |

## Kamai ka system (Sponsored Earn Tasks)

Paise **sponsor** (asli business) deta hai, users se kuch nahi liya jata. Koi deposit, referral ya "paise double" wala system nahi hai.

1. Admin > **Earn Tasks** mein task banayein: *Sponsor pays* (jo business aap ko deta hai, maslan Rs 800) aur *User reward* (maslan Rs 600). Farq (Rs 200) aap ka munafa hai.
2. User **Earn Money** page se task karta hai aur submit karta hai (user ko sirf apna reward nazar aata hai).
3. Admin > **Earn Reviews** mein approve kare to user ke **Wallet** mein reward khud add ho jata hai (sirf ek baar).
4. User **My Wallet** se withdrawal maangta hai (JazzCash / Easypaisa / Bank). Minimum default Rs 500 (`TASKPRO_MIN_WITHDRAW` se badlein). Ek waqt mein ek hi request.
5. Admin > **Payouts & Profit** mein account number dikhta hai. Aap apne JazzCash/Easypaisa/bank se paise bhej kar **Mark paid** dabate hain. Reject karein to paise wapas user ke wallet mein.
6. Isi page par sponsor revenue, users ko dene wale paise, aap ka profit aur baqi payouts ka hisaab hai.

Zaroori: sirf wohi task lagayein jis ka sponsor waqai paise de. Fake tasks ya jhoote wade na karein, warna users ka bharosa aur qanooni masla ho sakta hai.

## Security

- Passwords **scrypt** se hash hote hain (salt ke saath); plain password kahin save nahi hota.
- Sessions random token hain, database mein sirf unka hash; cookie `HttpOnly` + `SameSite=Lax`.
- Task unlock sirf server par hota hai: locked task ki details, start ya submit karne ki koshish 403 deti hai.
- Admin API par har request server par check hoti hai (sirf `role=admin`); normal user ko 403.
- Brute-force se bachao: galat login par lock, email/IP rate limits; login se pata nahi chalta ke email maujood hai ya nahi.
- CSRF bachao (custom header + Origin check), Content-Security-Policy, XSS se bachao (har cheez escape hoti hai), SQL injection se bachao (parameterized queries).

## Tests

```bash
python3 tests/test_api.py                          # backend API (127 checks)
NODE_PATH=$(npm root -g) node tests/ui_test.js     # asli browser mein poora flow (71 checks, Playwright chahiye)
```

## Folder

```
server.py        backend (API, database, auth, email, static files)
seed_tasks.py    100 tasks ka data
static/          frontend (index.html, css/style.css, js/core.js, js/admin.js, js/earn.js)
data/            database (taskpro.db) - khud ban jata hai
tests/           automated tests
```
