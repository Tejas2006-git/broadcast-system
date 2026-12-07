# Deployment Guide — Centralized Multi-Display Content Broadcasting System

This guide explains how to host the application online using free-tier cloud providers:
- **Database**: **Aiven for MySQL** *(free tier, no credit card required)* or **Railway MySQL**
- **Media Storage**: **Cloudinary** *(free 25 GB storage/bandwidth, persistent HTTPS URLs for images, videos & PDFs)*
- **Backend (Express + Socket.IO)**: **Render** *(free Web Service)*
- **Frontend (React + Vite)**: **Vercel** *(free Hobby tier)*

> **Important Free-Tier Notes**:
> - **Render Free Web Service** spins down after 15 minutes of inactivity; the first request after idle takes ~30–50 seconds to wake up. Local disk on Render is wiped on every restart/deploy, which is why **Cloudinary** (for files) and **MySQL** (for announcements) are configured for permanent persistence.
> - **Aiven MySQL Free Plan** enforces SSL (`DB_SSL=true`) and provides a default database named `defaultdb`. Both `backend/db.js` and `backend/server.js` are already configured to handle this automatically.

---

## Step 1 — Push Project to GitHub (Never Commit `.env`!)

A root `.gitignore` is already configured so `.env`, `node_modules/`, `dist/`, and local `backend/uploads/` test files will NOT be uploaded.

```bash
cd broadcast-system
git init
git add .
git commit -m "Prepare broadcast-system for cloud deployment"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/broadcast-system.git
git push -u origin main
```

---

## Step 2 — Create Hosted MySQL Database (Aiven or Railway)

### Option A: Aiven for MySQL (Free, No Credit Card)
1. Sign up at [https://console.aiven.io/](https://console.aiven.io/).
2. Click **Create service** -> choose **MySQL** -> **Free plan** -> select a region near you -> click **Create service**.
3. Wait ~2 minutes until status shows **Running**.
4. Copy the **Service URI** (looks like `mysql://avnadmin:PASSWORD@mysql-xxx.aivencloud.com:12345/defaultdb?ssl-mode=REQUIRED`).

### Option B: Railway MySQL
1. Sign up at [https://railway.app/](https://railway.app/).
2. Create a **New Project** -> **Database** -> **Add MySQL**.
3. Open the MySQL service -> **Variables** tab -> copy `MYSQL_PUBLIC_URL` (or `MYSQL_URL` if deploying backend on Railway).

### Importing Your Database Schema & Data
- **Automatic Option**: When your Render backend starts up for the first time, `backend/server.js` automatically creates all 5 tables (`admins`, `displays`, `media`, `broadcasts`, `broadcast_displays`), seeds `admin` / `admin123`, and seeds `LED01`–`LED11` if the database is empty.
- **Manual Full Data Migration (to copy existing media/broadcasts too)**:
  Run from your local terminal using XAMPP's `mysql.exe` (replace host, port, user, and database with your hosted credentials):
  ```bash
  mysql -h YOUR_HOST -P YOUR_PORT -u YOUR_USER -p --ssl-mode=REQUIRED defaultdb < database/broadcast_system_hosted_export.sql
  ```
  *(Use `database/schema_hosted.sql` instead if you only want a clean empty schema with seed admin + 11 displays.)*

---

## Step 3 — Create Free Cloudinary Account (Persistent Media Storage)

1. Sign up at [https://cloudinary.com/](https://cloudinary.com/) (free plan).
2. On the Cloudinary Dashboard, copy:
   - **Cloud Name**
   - **API Key**
   - **API Secret**

---

## Step 4 — Deploy Backend on Render

1. Go to [https://dashboard.render.com/](https://dashboard.render.com/) and sign in with GitHub.
2. Click **New +** -> **Web Service** -> select your `broadcast-system` repository.
3. Configure settings *(or use `render.yaml` Blueprint)*:
   - **Root Directory**: `backend`
   - **Runtime**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `node server.js`
   - **Instance Type**: `Free`
   - **Health Check Path**: `/api/health`
4. Add **Environment Variables** in Render:

   | Key | Example Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `DATABASE_URL` | `mysql://avnadmin:YOUR_PASSWORD@your-host.aivencloud.com:12345/defaultdb?ssl-mode=REQUIRED` |
   | `DB_SSL` | `true` |
   | `JWT_SECRET` | `generate_a_random_64_char_secret_string` |
   | `JWT_EXPIRES_IN` | `24h` |
   | `FRONTEND_URL` | `https://your-app-name.vercel.app` *(update after Step 5)* |
   | `ALLOW_VERCEL_PREVIEWS` | `true` |
   | `CLOUDINARY_CLOUD_NAME` | `your_cloud_name` |
   | `CLOUDINARY_API_KEY` | `your_api_key` |
   | `CLOUDINARY_API_SECRET` | `your_api_secret` |

5. Click **Create Web Service**. Once live, copy your Render URL (e.g., `https://broadcast-system-backend.onrender.com`).
6. Open `https://YOUR_RENDER_URL/api/health` in your browser and confirm `"database": "connected"` and `"storage": "cloudinary"`.

---

## Step 5 — Deploy Frontend on Vercel

1. Go to [https://vercel.com/](https://vercel.com/) and sign in with GitHub.
2. Click **Add New...** -> **Project** -> import your `broadcast-system` repository.
3. Configure settings:
   - **Framework Preset**: `Vite`
   - **Root Directory**: `frontend`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
4. Add **Environment Variable**:

   | Key | Example Value |
   |---|---|
   | `VITE_API_URL` | `https://broadcast-system-backend.onrender.com` *(your Render URL, NO trailing slash)* |

5. Click **Deploy**. Copy your live Vercel URL (e.g., `https://broadcast-system.vercel.app`).
6. **Final CORS Link**: Go back to **Render** -> **Environment** -> set `FRONTEND_URL` to your exact Vercel URL (`https://broadcast-system.vercel.app`) and save/redeploy.

---

## Step 6 — Change Default Admin Password Immediately

Once live, log in at `https://your-app.vercel.app` with `admin` / `admin123`, go to **Settings**, and change the admin password before sharing the URL.
