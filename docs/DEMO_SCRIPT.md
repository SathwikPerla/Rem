# Rem: 2 min 40 s demo script

Starts from a brand-new doctor signing up and setting up the clinic, then shows the core loop: speak the prescription → read-back → confirm → patient gets it on WhatsApp in Telugu → reminder → family partner → Taken → emergency safety → the doctor's day.
About 215 spoken words, so slow speech still fits. Every label below was checked against the running app on 1 Dec 2026.

Link: **http://127.0.0.1:5173** (local). Nothing is sent to a real phone.

## Mock roles

| Role | Who | Details |
|---|---|---|
| Doctor (clinic owner) | **Dr. Anjali Rao** | Logs in with **9000000001**. The code shows on screen. |
| Clinic | **Sunrise Family Clinic** | 040 2345 6789 · 12 Road No. 3, Banjara Hills · Hyderabad |
| Patient | **Ramesh Kumar** | 9876543210, reminders in **Telugu** ("Patient" tab on the phone) |
| Partner (wife, checks on him) | **Lakshmi** | 9123456780 ("Partner" tab on the phone) |
| Patients already in the clinic | Demo Patient One (Telugu, agreed), Demo Patient Two (Hindi, waiting to agree) | Shown on Today at the end |

## Before you press record

1. **Dry run on a different number** (for example **9000000055**), not 9000000001. 9000000001 is reset to a clinic that has not been set up yet. If you use it for the dry run, the setup wizard won't appear again until it is reset.
2. After the dry run: **Log out** (Settings → Log out). Open Practice once more (http://127.0.0.1:5173/practice after logging in) and click **Reset**, or just do the real take in a **new Incognito window**. Incognito is the easiest way to get a clean phone.
3. Chrome, zoom 100%, full screen, other tabs closed, Do Not Disturb on.
4. Keep this note open to copy from (pasting is faster and safer on camera than typing):
   - Clinic: `Dr. Anjali Rao` · `Sunrise Family Clinic` · `040 2345 6789` · `12 Road No. 3, Banjara Hills` · `Hyderabad`
   - The 4 lines in **Lines to paste** at the bottom.
5. Limits: 3 login codes per number per 10 minutes, 10 per hour from this computer. A dry run plus one take is fine.

## The script

**SAY** = what you speak. **DO** = what you click. The time is where you should be at the end of each part.

### 1. Hook (0:00 – 0:12) · Login screen is open

**SAY:** "In India a doctor gets about five minutes per patient. The patient forgets half of it and misses doses. Rem fixes that: the doctor just talks, and the patient gets the plan on WhatsApp in their own language."

### 2. Sign up (0:12 – 0:20)

**DO:** Type `9000000001` → **Get code** → **Use this code** → **Log in**.

**SAY:** "A new doctor signs up with just a mobile number."

### 3. Set up the clinic (0:20 – 0:45) · "Set up your clinic", 4 steps

**DO:**
- **Step 1, Clinic:** paste Your name, Clinic name, Clinic phone, Address, City → **Continue**.
- **Step 2, Opening hours:** tick **Monday** → **Copy Monday to Tuesday–Friday** → **Continue**.
- **Step 3, Languages:** open **Add a language…** (pause on the list so it shows), pick **English** (if it is not listed below already), then **Hindi**, then **Telugu** → **Save clinic**.
- **Step 4, Alerts:** point at "Urgent alerts after clinic hours" → **Finish and open Rem**.

**SAY:** "Clinic details once. Opening hours, so Rem can tell patients honestly when the clinic is closed. The languages my patients read. And urgent alerts reach me even after hours."

### 4. Open Practice mode (0:45 – 0:52)

**DO:** Left menu **Settings** → **Practice mode**.

**SAY:** "Practice mode: my screen on the left, the patient's WhatsApp on the right."

### 5. Dictate (0:52 – 1:20) · Prescription tab

**DO:** Paste line 1 → **Send**. Line 2 → **Send**. Line 3 → **Send**.
(The patient bar fills in: *Ramesh Kumar · 9876543210 · reminders in Telugu · Companion: Lakshmi*, and 2 medicine cards appear.)

**SAY:** "I talk the way I normally would: new patient Ramesh, Telugu, his wife Lakshmi as a partner, and his two medicines. I'm typing for the recording, but the mic takes speech in English, Hindi or Telugu."

### 6. Read-back and confirm (1:20 – 1:40)

**DO:** Paste line 4 (`done`) → **Send**. Point at "I heard 2 medicines…". Click **Confirm & send**.

**SAY:** "Rem reads it back: five hundred in digits and words, so fifteen and fifty never get mixed up. Nothing reaches the patient until I confirm, and Rem never adds a medicine or a dose."

### 7. Patient's WhatsApp (1:40 – 1:52) · look at the phone

**SAY:** "Ramesh gets the plan in Telugu with every medicine and time, plus a voice note for patients who can't read."

### 8. Reminder, partner, Taken (1:52 – 2:18)

**DO:** Top bar **⏭ Next dose**. The 8:00 Telugu reminder appears with two buttons. Talk for about 15 seconds, then click the **Partner (2)** tab: "Did Ramesh take Metformin?" with **అవును / లేదు** (Yes / No).

**SAY:** "8 a.m.: a reminder with one-tap buttons. If Ramesh doesn't answer, Rem asks Lakshmi to check on him."

**DO:** Click the **Patient** tab. Scroll the phone down a little and tap **వేసుకున్నాను** (Taken).

**SAY:** "He taps Taken. Recorded, and he's thanked."

### 9. Safety (2:18 – 2:32)

**DO:** Phone **Type a reply** box: `I have chest pain` → Enter. Then on the doctor side click **Alerts (1)**.

**SAY:** "Chest pain: Rem tells him to call 108 straight away and flags it to me. It never gives medical advice itself."

### 10. Close (2:32 – 2:40)

**DO:** Left menu **Today**.

**SAY:** "And this is my day: plans sent, who's waiting to agree, missed doses and questions. Rem: your doctor's words, remembered."

**Stop recording.**

## Lines to paste

1. `New patient Ramesh Kumar, 9876543210, reminders in Telugu.`
2. `Companion mode on, partner Lakshmi, 9123456780.`
3. `Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5 once at night for 30 days.`
4. `done`

## If something goes wrong

- **Setup wizard does not appear for 9000000001**: it was already completed (probably in a dry run). Ask Claude to reset the demo clinic's setup, or record with a fresh number such as 9000000066. Today will then be empty at the end, so close on the Practice screen instead.
- **"Too many requests" at login**: wait 10 minutes, or use another 90000000xx number.
- **Phone already has old messages**: **Reset** (top right of the Practice bar), or use Incognito.
- **Partner tab still empty**: wait a few more seconds or click **+15 min**.
- **Running long**: shorten step 3 to one sentence, then skip step 9 if needed. The story still works.
- **Today shows nothing from Ramesh**: expected. Practice mode runs only in this browser and never touches the real clinic. Today shows the clinic's real patients.
