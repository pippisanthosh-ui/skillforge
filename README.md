# SkillForge — Protected Classroom Portal

Full-stack TypeScript web application (React + Vite + Tailwind CSS + Express) for invite-only live classrooms with device-locked student authentication, facial verification check-in, multi-participant video tiles, live screen/whiteboard/slides sharing, doubt-tagged chat, 6-stage meeting workflow, and teacher-only Gmail post-class reporting.

## Real Zoom-Style Media (WebRTC) + Member-Only Access

- **Only specific members can use the app:** the teacher adds particular
  members (name, permanent member number, own email, password) to the roster.
  A person must be on that roster, enter the correct email + password, pass
  face verification, and use their one locked device to get a session token.
  Anyone else opening the class link is blocked at login. Media signalling
  only travels over the authenticated class WebSocket (teacher token, or
  roster student token + device), so outsiders cannot join camera/mic/screen
  even with the link.
- **Real live camera, microphone and screen sharing (WebRTC, browser-to-browser):**
  `src/components/RealMediaRoom.tsx` — Zoom-style bottom controls (Unmute,
  Start Video, green Share Screen / Stop Share), live shared-screen stage,
  participant video grid, reactions, fullscreen stage, and Settings
  (mirror self-view, low-bandwidth camera).
- **Host settings (teacher only, enforced by the server):** Mute All Members,
  and Allow/Block member screen sharing.
- **Full Zoom-style meeting toolbar:** Mute (microphone picker + audio
  settings), Start Video (camera picker), Security (Lock Meeting — locked
  rooms refuse new media connections on the server, Copy Invite Link, host
  controls), Participants, Chat, Share (with optional computer/tab sound so
  members hear shared audio), React (+ Raise Hand), Polls (host creates,
  members vote, host shows results), More (Live Captions, Record, Rename,
  Settings), and End/Leave (End Meeting for All for the host).
- **Zoom-style Settings window:** General (display name, invite link),
  Audio (mic picker, input-level meter, speaker test, echo/noise/auto-gain),
  Video (camera picker + preview, mirror, low-bandwidth), Share Screen
  (share sound, optimize-for-video, auto-switch to shared screen), Chat
  (host allow/block member chat), Captions (live speech-to-text caption bar),
  and Recording (local .webm download of your screen/camera + mic sound).
- Click any participant tile to **pin** them on the stage (spotlight), like Zoom.
- The older snapshot tiles, whiteboard/slides/notes studio, workflow stages
  and classroom chrome panels were removed from the UI for a clean,
  Zoom-like classroom; chat/comment box, attendance and teacher-only
  reports continue to work as before.

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Vite PWA (`vite-plugin-pwa`)
- **Backend:** Express (`server.ts`) with REST polling & JSON persistence (`.data/`)
- **Auth / Email:** Firebase Web Auth (`firebase-applet-config.json`) + Google Gmail API (`gmail.send` scope, client-side OAuth)

## Getting Started (Local Development)

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Fill in optional variables in `.env` as needed (`APP_URL`, `GEMINI_API_KEY`, Android TWA fields).

3. **Start the development server (runs on port 3000):**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Production Build & Run

```bash
npm run build
npm start
```

Type-checking / linting:
```bash
npm run lint
```

## Project Structure

- `server.ts` — Express API server + Vite middleware in dev / static `dist/` serving in production
- `server/smruDirectory.ts` — Default directory candidates seed
- `src/App.tsx` — Root routing (`teacher`, `student`, `flowchart`) and session orchestration
- `src/components/` — TeacherPortal, StudentPortal, ClassroomSession, SendGmailReportModal, ExampleDemoModal, FlowChartModal, PlayStoreGuideModal
- `src/utils/` — Device fingerprint locking (`deviceLock.ts`), Gmail OAuth (`gmailAuth.ts`), PWA helpers
- `public/assets/videos/` — Narrated walkthrough MP4 video, WebVTT captions, and chapter timestamps
- `firebase-applet-config.json` — Public Firebase client configuration for Gmail OAuth

