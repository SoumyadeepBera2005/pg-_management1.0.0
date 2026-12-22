# UpKeep deployment: Render + Vercel

এই guide-এ API/backend Render-এ এবং React frontend Vercel-এ deploy হবে। Frontend-এর সব API call `/api/...` path ব্যবহার করে, তাই Vercel rewrite দিয়ে সেগুলো Render API-তে পাঠাতে হবে।

## 0. আগে secret নিরাপদ করুন

আগের chat-এ database password, JWT secret এবং VAPID key দেখা গেছে। Production deploy-এর আগে সেগুলো rotate করুন:

1. TiDB Cloud-এ database user-এর password বদলান।
2. নতুন random `JWT_SECRET` বানান। PowerShell-এ চালান:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

3. VAPID key pair নতুন করে বানান। `backend` directory-তে চালান:

   ```powershell
   npx web-push generate-vapid-keys
   ```

4. পুরনো VAPID private key আর ব্যবহার করবেন না। নতুন public/private pair Render-এ রাখুন। JWT secret বদলালে আগের login token invalid হবে, সবাইকে আবার login করতে হবে।

Secret chat, Git, screenshot বা frontend code-এ রাখবেন না। `.env` Git ignore করা আছে; `.env.example`-এ শুধু খালি placeholder রাখুন। Vercel-এর `VITE_*` variables browser bundle-এ প্রকাশিত হয়—এখানে কোনো password, JWT secret বা private key দেবেন না।

## 1. Database প্রস্তুত করুন

TiDB Cloud-এ database reachable আছে এবং database user-এর access আছে নিশ্চিত করুন। Production-এ TLS চালু রাখুন (`DB_SSL=true`)। Connection host/port/user/password/name Render-এ environment variables হিসেবে যাবে।

## 2. Backend Render-এ deploy করুন

1. Git repository GitHub-এ push করুন, `.env` file push করবেন না.
2. Render Dashboard → **New** → **Web Service** → repository connect করুন.
3. Settings দিন:

   | Setting | Value |
   | --- | --- |
   | Root Directory | `backend` |
   | Runtime | `Node` |
   | Build Command | `npm install` |
   | Start Command | `npm start` |
   | Health Check Path | `/api/health` |

4. Render-এর **Environment** tab-এ নিচের variable-গুলো যোগ করুন. Secret value শুধু Render-এ paste করবেন; এই file বা Git-এ নয়.

   | Variable | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `DB_HOST` | TiDB Cloud host |
   | `DB_PORT` | `4000` (আপনার TiDB endpoint-এর port) |
   | `DB_USER` | TiDB user |
   | `DB_PASSWORD` | সদ্য rotate করা password |
   | `DB_NAME` | `prent_db` (আপনার database name) |
   | `DB_SSL` | `true` |
   | `JWT_SECRET` | সদ্য তৈরি random secret |
   | `JWT_EXPIRES_IN` | `7d` |
   | `CLIENT_ORIGIN` | প্রথমে Vercel URL না থাকলে পরে বসান; নিচের ধাপ দেখুন |
   | `VAPID_PUBLIC_KEY` | নতুন pair-এর public key |
   | `VAPID_PRIVATE_KEY` | নতুন pair-এর private key |

   Render নিজে `PORT` দেয়; সাধারণত সেটি নিজে যোগ/override করার দরকার নেই। Backend ওই `PORT`-এ listen করে।

5. **Create Web Service** চাপুন এবং deploy log-এ server চালু হয়েছে দেখুন। Render URL লিখে রাখুন, যেমন `https://upkeep-api-xxxx.onrender.com`.
6. Browser-এ `https://YOUR-RENDER-URL/api/health` খুলুন। `{ "ok": true, ... }` এলে API চালু।

### Database schema একবার initialize করুন

Deploy-এর পর, এবং পরে schema-তে নতুন column যোগ করা প্রতিটি update-এর পর Render service-এর Shell খুলে backend root-এ এই command চালান:

```sh
npm run db:init
```

এটি Render-এর configured database-এ schema তৈরি/হালনাগাদ করবে। Command সফল হওয়ার পর Render log দেখুন। Deploy build command-এ `db:init` যোগ করবেন না—প্রতিটি deploy-এ migration স্বয়ংক্রিয়ভাবে চালানোর ব্যবস্থা এখন এই project-এ নেই।

## 3. Frontend Vercel-এ deploy করুন

1. Vercel Dashboard → **Add New** → **Project** → একই Git repository import করুন.
2. **Root Directory** হিসেবে `client` নির্বাচন করুন.
3. Build settings:

   | Setting | Value |
   | --- | --- |
   | Framework Preset | `Vite` |
   | Install Command | `npm install` |
   | Build Command | `npm run build` |
   | Output Directory | `dist` |

4. Environment Variables-এ এই variable যোগ করুন এবং আপাতত **Production** environment নির্বাচন করুন:

   | Key | Value |
   | --- | --- |
   | `VITE_API_URL` | Render API base URL, যেমন `https://upkeep-api-xxxx.onrender.com` |

   URL-এর শেষে slash দেবেন না. `VITE_API_URL` browser bundle-এ দেখা যায়; এটি শুধু public API URL, secret নয়. কোনো password, JWT secret বা private key এখানে দেবেন না.

5. Deploy করুন, তারপর Vercel production domain কপি করুন.
6. Render → Environment-এ `CLIENT_ORIGIN`-এ exact Vercel origin দিন, protocol সহ এবং শেষে slash ছাড়া, যেমন `https://upkeep-yourname.vercel.app`. Custom domain থাকলে সেটিও comma দিয়ে যোগ করুন. Save করে backend redeploy করুন.
7. Render API URL বদলালে Vercel-এর `VITE_API_URL` update করে frontend redeploy করুন.

## 5. Deploy শেষে যাচাই করুন

1. Vercel app খুলে DevTools → Network-এ `/api/health` request সফল হচ্ছে দেখুন.
2. Test account দিয়ে login, members, bills ও tasks load করুন; bill/task action-এর response পরীক্ষা করুন.
3. HTTPS-এ push permission দিন এবং task reminder-এর জন্য subscription তৈরি হচ্ছে নিশ্চিত করুন. Android Chrome-এ install করা PWA-র জন্য production HTTPS domain ব্যবহার করুন.
4. Vercel build output-এ DB credentials, JWT secret বা VAPID private key নেই নিশ্চিত করুন.
5. Render logs-এ `ENOTFOUND`, `ECONNREFUSED`, CORS error বা database auth error থাকলে Render environment values ও TiDB allowlist/connection settings যাচাই করুন.

## গুরুত্বপূর্ণ uptime বিষয়

Task reminder scheduler backend process-এর ভেতরে চলে এবং India time-এ সকাল ৮টা ও সন্ধ্যা ৮টার reminder পাঠায়। Render instance ঘুমিয়ে গেলে ওই সময় reminder পাঠানো নাও হতে পারে। তাই নিয়মিত push reminder দরকার হলে Render-এ always-on instance ব্যবহার করুন. Free instance sleep/spin-down করলে schedule-এর জন্য নির্ভরযোগ্য নয়. একাধিক backend instance চালাবেন না, কারণ scheduler-টি একাধিক instance-এ duplicate reminder পাঠাতে পারে.

## Secret-এর অবস্থান

| Data | কোথায় থাকবে |
| --- | --- |
| TiDB password, JWT secret, VAPID private key | শুধু Render environment |
| VAPID public key | Render-এ থাকবে; app-এর push subscription flow-তে browser-এ প্রকাশিত হতে পারে |
| Render API URL | Vercel `VITE_API_URL`-এ; এটি secret নয় |
| Frontend source/build | কোনো backend secret থাকবে না |

Reference: [Render Node/Express deployment](https://render.com/docs/deploy-node-express-app), [Render health checks](https://render.com/docs/health-checks), [Render environment variables](https://render.com/docs/configure-environment-variables), [Vercel rewrites](https://vercel.com/docs/routing/rewrites).

