# Rem: 3-minute demo script

Target: about **2 min 40 s**, so there is room for slow speech. About 230 spoken words.
Everything happens in **Practice mode**: the doctor screen is on the left and the patient's and partner's WhatsApp is the phone on the right. Nothing is sent to a real phone.

## Mock roles

| Role | Who | Details |
|---|---|---|
| Doctor | **Dr. Demo Owner**, Demo Clinic, Hyderabad | Logs in with **9000000001** (code shows on the login screen) |
| Patient | **Ramesh Kumar** | 9876543210, reminders in **Telugu** (the "Patient" tab on the phone) |
| Partner (family member who checks on him) | **Lakshmi** | 9123456780 (the "Partner" tab on the phone) |
| Other patients already in the clinic | Priya Sharma (Hindi), Lakshmi Rao (Telugu), Demo Patient One/Two | Already on the Today screen, made-up data |

## Before you press record (2 minutes)

1. Open **http://127.0.0.1:5173** in Chrome. Log in as **9000000001**, tap **Use this code**.
2. Click **Practice** in the left menu (or go to http://127.0.0.1:5173/practice). Click **Reset** so the phone is empty.
3. Make sure **Demo mode** is ticked (top bar). That makes reminders repeat every 15 seconds instead of 15 minutes.
4. Browser zoom 100%, window full screen, close other tabs. Mute notifications (Do Not Disturb).
5. Keep the four lines from **Lines to paste** below open in a note, so you can copy each one quickly. Typing is safer than the mic for a recording; if you want to use the mic, say the same lines.
6. Do one dry run, then click **Reset** again before the real take.

## The script

Times are where you should be at the end of each part. **SAY** is what you speak. **DO** is what you click.

### 1. The problem (0:00 to 0:20) — on the Practice screen

**SAY:** "In India, a doctor sees a patient for about five minutes. The patient walks out, forgets half the instructions, and misses doses. This is Rem. The doctor just talks, and the patient gets the plan on WhatsApp, in their own language."

### 2. Doctor dictates (0:20 to 1:00)

**DO:** Paste line 1, press **Send**. Paste line 2, **Send**. Paste line 3, **Send**.

**SAY:** "I'm Dr. Demo Owner. I add my patient, Ramesh, who wants messages in Telugu, and his wife Lakshmi as a partner who checks on him. Then I say the medicines, the way I normally would."

(Two green medicine cards appear: Metformin and Amlodipine, with dose, times and duration.)

### 3. Read-back and confirm (1:00 to 1:25)

**DO:** Paste line 4 (`done`), **Send**. Point at the "I heard 2 medicines…" read-back. Then click **Confirm & send**.

**SAY:** "Rem reads it back to me, with the numbers in digits and words, so fifteen and fifty never get mixed up. Nothing goes to the patient until I confirm. Rem never adds a medicine or a dose on its own."

### 4. Patient gets the plan (1:25 to 1:45) — look at the phone

**SAY:** "Now I'm Ramesh. The plan arrives on WhatsApp in Telugu, with each medicine and its time, and a voice note for patients who can't read."

### 5. Reminder and the partner (1:45 to 2:15)

**DO:** Click **⏭ Next dose** (top bar). The clock jumps to 8:00 AM and a Telugu reminder appears with two buttons: **వేసుకున్నాను** (Taken) and **తర్వాత గుర్తు చేయండి** (Remind later). Don't tap yet. Talk for about 15 seconds; a repeat reminder arrives and the **Partner** tab shows a red **(2)**. Click the **Partner** tab.

**SAY:** "At 8 a.m. Ramesh gets a reminder with one-tap buttons. If he doesn't answer, Rem reminds him again, and asks Lakshmi: has Ramesh taken his medicine? Yes or no."

**DO:** Click the **Patient** tab, tap the last **వేసుకున్నాను** (Taken) button. A "✅ thank you, recorded" reply appears.

**SAY:** "He taps Taken, and the dose is recorded."

### 6. Safety (2:15 to 2:35)

**DO:** In the phone's **Type a reply** box, type `I have chest pain` and press Enter. The bot answers in Telugu: the doctor has been told, and if it is an emergency, call 108. Then click the **Alerts** tab on the doctor side: it shows **EMERGENCY WORDS · Ramesh Kumar: "I have chest pain"**.

**SAY:** "If a patient writes something serious, like chest pain, Rem tells them to call 108 and flags it for the doctor right away. It never gives medical advice itself."

### 7. Close (2:35 to 2:50) — click **Today** in the left menu

**SAY:** "And this is the doctor's day: plans sent, missed doses and questions, all in one place. Rem: your doctor's words, remembered for you."

**Stop recording.**

## Lines to paste

1. `New patient Ramesh Kumar, 9876543210, reminders in Telugu.`
2. `Companion mode on, partner Lakshmi, 9123456780.`
3. `Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5 once at night for 30 days.`
4. `done`

Checked on 1 Dec 2026 by running these exact steps in the app: the read-back names both medicines, Ramesh and Lakshmi; the plan and reminders arrive in Telugu; Lakshmi is asked at 8:15; Taken is recorded; chest pain gets the 108 reply and an Alert. The clicks take about 35 seconds, so nearly all of the 3 minutes is your speaking time.

## If something goes wrong

- **Login says "too many requests"**: only 3 codes per number every 10 minutes. Wait 10 minutes, or stay logged in from the dry run (you don't need to log in again).
- **Phone already has old messages**: click **Reset** (top right of the Practice bar).
- **Partner tab is empty**: wait a few more seconds (Demo mode asks the partner 15 seconds after the reminder) or click **+15 min**.
- **Running long**: skip part 6 (Safety). It still makes sense without it.
