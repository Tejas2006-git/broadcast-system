# BroadcastHub — Centralized Multi-Display Broadcasting System

## 📋 Complete Setup & Run Guide

---

## 🗂️ Project Structure

```
broadcast-system/
├── backend/                    # Node.js + Express + Socket.IO
│   ├── server.js               # Main server entry point
│   ├── db.js                   # MySQL connection pool
│   ├── .env                    # Environment variables
│   ├── routes/
│   │   ├── auth.js             # Login, logout, change password
│   │   ├── displays.js         # CRUD for LED displays
│   │   ├── media.js            # Upload, list, delete media
│   │   └── broadcasts.js       # Create & manage broadcasts
│   ├── middleware/
│   │   └── auth.js             # JWT authentication middleware
│   └── uploads/                # Uploaded media files stored here
│
├── frontend/                   # React + Vite
│   ├── src/
│   │   ├── App.jsx             # Routes & global styles
│   │   ├── main.jsx            # React entry point
│   │   ├── context/
│   │   │   └── AuthContext.jsx # Authentication context
│   │   ├── components/
│   │   │   └── Layout.jsx      # Sidebar + main layout
│   │   └── pages/
│   │       ├── Login.jsx           # Admin login page
│   │       ├── Dashboard.jsx       # Overview with stats & charts
│   │       ├── Displays.jsx        # Display management
│   │       ├── MediaLibrary.jsx    # Upload & manage media
│   │       ├── CreateBroadcast.jsx # 4-step broadcast wizard
│   │       ├── BroadcastHistory.jsx# Broadcast log & management
│   │       ├── Settings.jsx        # Account & system settings
│   │       └── DisplayPlayer.jsx   # LED display player page
│   ├── index.html
│   ├── package.json
│   └── vite.config.js          # Vite + API proxy config
│
├── database/
│   └── schema.sql              # MySQL database schema + seed data
│
├── scripts/
│   ├── setup.js                # Terminal: install backend + frontend deps
│   └── start-all.js            # Terminal: run backend + frontend together
├── package.json                # Root terminal commands (npm run setup / npm start)
├── setup.bat                   # Windows: install all dependencies
└── start.bat                   # Windows: start both servers
```

---

## 🛠️ Prerequisites

Install the following before running the project:

| Tool | Download |
|------|----------|
| **Node.js** (v18+) | https://nodejs.org/ |
| **MySQL** (v8+) | https://dev.mysql.com/downloads/ |

---

## ⚙️ Step 1 — MySQL Database Setup

1. Open **MySQL Workbench** or **MySQL Command Line**
2. Run the following commands:

```sql
-- Create the database
CREATE DATABASE broadcast_system;

-- Then run the full schema file:
SOURCE path/to/database/schema.sql;
```

Or open `database/schema.sql` in MySQL Workbench and execute it.

---

## ⚙️ Step 2 — Configure Backend Environment

Open `backend/.env` and update your MySQL credentials:

```env
PORT=5000
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=                              ← blank by default for XAMPP (or set your MySQL password)
DB_NAME=broadcast_system
JWT_SECRET=broadcast_system_secret_key_2024_change_in_production
JWT_EXPIRES_IN=24h
FRONTEND_URL=http://localhost:5173
NODE_ENV=development
```

---

## ⚙️ Step 3 — Install Dependencies

**Option A: Single terminal command (Recommended)**
```bash
npm run setup
```

**Option B: Manual install**
```bash
# Install backend dependencies
cd backend
npm install

# Install frontend dependencies
cd ../frontend
npm install
```

**Option C: Run setup.bat (Windows)**
```
Double-click setup.bat
```

---

## 🚀 Step 4 — Start the Application

**Option A: Run Backend + Frontend in ONE terminal (Recommended)**
```bash
npm start
```
*(Automatically installs any missing dependencies, checks MySQL on port 3306, and runs both Backend and Frontend in the same terminal with `[BACKEND ]` and `[FRONTEND]` logs. Press `Ctrl+C` to stop both.)*

**Option B: Run in TWO separate terminals**

Terminal 1 — Backend:
```bash
cd backend
npm start
```

Terminal 2 — Frontend:
```bash
cd frontend
npm run dev -- --host
```

**Option C: Run start.bat (Windows)**
```
Double-click start.bat
```

---

## 🌐 Application URLs

| URL | Description |
|-----|-------------|
| `http://localhost:5173` | Admin Dashboard |
| `http://localhost:5000/api` | Backend API |
| `http://localhost:5173/display/LED01` | Display Player — LED01 |
| `http://localhost:5173/display/LED02` | Display Player — LED02 |
| `http://localhost:5173/display/LED03` | Display Player — LED03 |
| `http://localhost:5173/display/LED04` | Display Player — LED04 |
| `http://localhost:5173/display/LED05` | Display Player — LED05 |
| `http://localhost:5173/display/LED06` | Display Player — LED06 |
| `http://localhost:5173/display/LED07` | Display Player — LED07 |
| `http://localhost:5173/display/LED08` | Display Player — LED08 |
| `http://localhost:5173/display/LED09` | Display Player — LED09 |
| `http://localhost:5173/display/LED10` | Display Player — LED10 |
| `http://localhost:5173/display/LED11` | Display Player — LED11 |

---

## 🔐 Admin Credentials

| Field | Value |
|-------|-------|
| Username | `admin` |
| Password | `admin123` |

### How to Change Credentials
- **Via Dashboard**: Go to `Settings → Change Password`
- **Via MySQL**: 
  ```sql
  UPDATE admins SET password_hash = '$2b$10$NEW_BCRYPT_HASH' WHERE username = 'admin';
  ```
  Generate a new bcrypt hash using Node.js:
  ```js
  const bcrypt = require('bcrypt');
  const hash = await bcrypt.hash('your_new_password', 10);
  ```

---

## 📡 Testing the Core Broadcast Feature

**Step-by-step demonstration:**

1. **Open Admin Dashboard** → `http://localhost:5173` → Log in
2. **Upload Media** → Go to Media Library → Drag & drop an image or video
3. **Open Display Windows** — Open these in 4 separate browser windows/tabs:
   - `http://localhost:5173/display/LED01`
   - `http://localhost:5173/display/LED02`
   - `http://localhost:5173/display/LED03`
   - `http://localhost:5173/display/LED04`
4. **Create Group Broadcast**:
   - Go to Create Broadcast
   - Step 1: Select your uploaded media
   - Step 2: Check LED01, LED02, LED03, LED04
   - Step 3: Select "Group Broadcast"
   - Step 4: Enter a title → Click "Start Broadcast"
5. **Verify** → All 4 display windows should instantly show the same content
6. **Individual Broadcast** → Repeat with "Individual Broadcast" and assign different media to each display

---

## ➕ Adding a New LED Display

**Method 1 — Via Dashboard:**
1. Go to Display Management
2. Click "Add Display"
3. Enter Display ID (e.g. `LED12`), name, and location
4. The player URL will be: `http://localhost:5173/display/LED12`

**Method 2 — Via MySQL:**
```sql
INSERT INTO displays (display_id, name, location, description, status, is_active)
VALUES ('LED12', 'LED Display 12', 'New Location', 'Description', 'offline', TRUE);
```

---

## 🗄️ Database Schema Overview

```
admins              → Admin login accounts
displays            → All LED display registrations  
media               → Uploaded files (images, videos, PDFs, announcements)
broadcasts          → Broadcast records with settings
broadcast_displays  → Junction: which display plays what content
```

---

## 🔌 Real-Time Architecture

```
Admin Dashboard ──→ POST /api/broadcasts ──→ MySQL (save)
       │
       └──→ Socket.IO emit('start-broadcast') ──→ Server
                                                     │
                               ┌─────────────────────┤
                               │                     │
                           LED01 player          LED02 player
                        socket('content-update') socket('content-update')
                               │                     │
                          Displays image          Displays same image
```

---

## 📦 Backend API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/login` | Admin login |
| GET | `/api/auth/verify` | Verify JWT token |
| PUT | `/api/auth/change-password` | Change password |
| GET | `/api/displays` | List all displays |
| GET | `/api/displays/stats` | Get stats |
| POST | `/api/displays` | Add display |
| PUT | `/api/displays/:id` | Update display |
| DELETE | `/api/displays/:id` | Delete display |
| GET | `/api/media` | List all media |
| POST | `/api/media/upload` | Upload file |
| POST | `/api/media/announcement` | Create text announcement |
| DELETE | `/api/media/:id` | Delete media |
| GET | `/api/broadcasts` | List all broadcasts |
| POST | `/api/broadcasts` | Create broadcast |
| PUT | `/api/broadcasts/:id/stop` | Stop broadcast |
| DELETE | `/api/broadcasts/:id` | Delete broadcast |

---

## 🔧 Troubleshooting

| Problem | Solution |
|---------|----------|
| "Cannot connect to database" | Check `.env` DB credentials, ensure MySQL is running |
| "token is invalid" | Log out and log back in |
| Display not receiving content | Ensure the display player URL is open in a browser tab |
| "EADDRINUSE port 5000" | Kill existing process: `netstat -ano \| findstr 5000` |
| Uploads not working | Ensure `backend/uploads/` directory exists |
| Socket not connecting | Check that backend is running on port 5000 |

---

© 2025 BroadcastHub — Centralized Multi-Display Broadcasting System
